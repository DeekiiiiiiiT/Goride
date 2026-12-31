import React, { createContext, useContext, useState, useEffect } from 'react';
import { businessTypeForLines, knownServiceLines, type OrgServiceLine } from '@roam/business-config';
import { BusinessType } from '../../types/data';
import { DEFAULT_BUSINESS_TYPE, isValidBusinessType } from '../../utils/businessTypes';
import { api } from '../../services/api';
import { supabase } from '../../utils/supabase/client';
import { fetchEnterpriseModules } from '../../services/enterpriseModulesClient';
import {
  confirmedServiceLines,
  readCachedServiceLines,
  writeCachedServiceLines,
} from '../../utils/orgShellCache';
import { useAuth } from './AuthContext';

export type ServiceLine = OrgServiceLine;

interface BusinessConfigContextType {
  businessType: BusinessType;
  serviceLines: ServiceLine[];
  primaryServiceLine: ServiceLine;
  setBusinessType: (type: BusinessType) => void;
  refreshConfig: () => Promise<void>;
  isLoading: boolean;
  /** The server hasn't said which services this company has, so what we show is the last known or a guess. */
  linesUnsure: boolean;
}

const BusinessConfigContext = createContext<BusinessConfigContextType>({
  businessType: DEFAULT_BUSINESS_TYPE,
  serviceLines: ['rideshare'],
  primaryServiceLine: 'rideshare',
  setBusinessType: () => {},
  refreshConfig: async () => {},
  isLoading: true,
  linesUnsure: false,
});

function normalizeServiceLines(raw: unknown): ServiceLine[] {
  const out = knownServiceLines(raw);
  return out.length ? out : ['rideshare'];
}

export function BusinessConfigProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [businessType, setBusinessTypeState] = useState<BusinessType>(DEFAULT_BUSINESS_TYPE);
  const [serviceLines, setServiceLines] = useState<ServiceLine[]>(
    () => readCachedServiceLines() ?? ['rideshare'],
  );
  const [isLoading, setIsLoading] = useState(true);
  const [linesUnsure, setLinesUnsure] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const refreshConfig = async () => {
    setReloadToken((t) => t + 1);
  };

  useEffect(() => {
    async function loadBusinessConfig() {
      setIsLoading(true);
      let sure = false;
      try {
        const prefs = await api.getPreferences();
        let orgLines: ServiceLine[] = confirmedServiceLines(user?.id) ?? normalizeServiceLines(prefs?.serviceLines);

        try {
          const { data: { session } } = await supabase.auth.getSession();
          const token = session?.access_token;
          if (token) {
            const data = await fetchEnterpriseModules(token);
            if (data) {
              const lines = normalizeServiceLines(data.serviceLines);
              if (lines.length) orgLines = lines;
              sure = true;
            }
          }
        } catch {
          /* fall back to prefs/meta */
        }

        setServiceLines(orgLines);
        // Only what the server confirmed is remembered: a guess here once turned other kinds of company into rideshare.
        if (sure) writeCachedServiceLines(orgLines, user?.id);
        const derived = businessTypeForLines(orgLines);

        if (prefs?.businessType && isValidBusinessType(prefs.businessType)) {
          setBusinessTypeState(prefs.businessType);
        } else {
          setBusinessTypeState(derived);
        }
        localStorage.setItem('preference_business_type', derived);
      } catch (err) {
        console.log('BusinessConfigContext: Failed to load preferences, using fallbacks:', err);
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const metaLines = confirmedServiceLines(user?.id) ?? knownServiceLines(session?.user?.user_metadata?.serviceLines);
          if (metaLines.length) {
            setServiceLines(metaLines);
            const derived = businessTypeForLines(metaLines);
            setBusinessTypeState(derived);
            localStorage.setItem('preference_business_type', derived);
            return;
          }
          const metaBt = session?.user?.user_metadata?.businessType;
          if (metaBt && isValidBusinessType(metaBt)) {
            setBusinessTypeState(metaBt);
            localStorage.setItem('preference_business_type', metaBt);
            return;
          }
        } catch (_) { /* ignore */ }

        const local = localStorage.getItem('preference_business_type');
        if (local && isValidBusinessType(local)) {
          setBusinessTypeState(local);
        }
      } finally {
        setLinesUnsure(!sure && Boolean(user?.id));
        setIsLoading(false);
      }
    }

    void loadBusinessConfig();
  }, [reloadToken, user?.id]);

  // One dropped answer shouldn't leave a company with the wrong menus: ask again until the server says.
  useEffect(() => {
    if (!linesUnsure || isLoading) return;
    const t = window.setTimeout(() => setReloadToken((n) => n + 1), Math.min(60_000, 3_000 * 2 ** Math.min(reloadToken, 5)));
    return () => window.clearTimeout(t);
  }, [linesUnsure, isLoading, reloadToken]);

  const setBusinessType = (type: BusinessType) => {
    if (isValidBusinessType(type)) {
      setBusinessTypeState(type);
      localStorage.setItem('preference_business_type', type);
    }
  };

  const primaryServiceLine: ServiceLine = serviceLines.includes('rideshare')
    ? 'rideshare'
    : serviceLines[0] ?? 'rideshare';

  return (
    <BusinessConfigContext.Provider
      value={{ businessType, serviceLines, primaryServiceLine, setBusinessType, refreshConfig, isLoading, linesUnsure }}
    >
      {children}
    </BusinessConfigContext.Provider>
  );
}

export function useBusinessConfig() {
  return useContext(BusinessConfigContext);
}
