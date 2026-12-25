import { useEffect, useState } from 'react';
import { publicGet } from '../api';
import { carQuery, openCar } from '../live/stock';
import { ExploreLoadingScreen } from './generated/ExploreLoadingScreen';
import { PartsCategoriesScreen } from './generated/PartsCategoriesScreen';
import { PartsComingSoonScreen } from './generated/PartsComingSoonScreen';

export function PartsGate() {
  const [soon, setSoon] = useState<boolean | null>(null);
  useEffect(() => {
    void openCar().then((car) => {
      const query = carQuery(car);
      if (!query) return setSoon(true);
      return publicGet<{ comingSoon?: boolean; parts?: unknown[] }>(`/parts?${query}`)
        .then((body) => setSoon(Boolean(body.comingSoon) || (body.parts || []).length === 0))
        .catch(() => setSoon(true));
    });
  }, []);
  if (soon == null) return <ExploreLoadingScreen />;
  if (soon) return <PartsComingSoonScreen />;
  return <PartsCategoriesScreen />;
}
