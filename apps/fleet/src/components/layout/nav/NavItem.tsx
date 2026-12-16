import React from 'react';
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from '../../ui/sidebar';
import { cn } from '../../ui/utils';

type NavItemProps = {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick?: () => void;
};

export function NavItem({ icon, label, active = false, onClick }: NavItemProps) {
  const { mobileNavPush } = useSidebar();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        tooltip={label}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative',
          mobileNavPush && 'justify-center gap-0 px-0',
          active
            ? 'min-h-12 rounded-[14px] bg-gradient-to-r from-indigo-600 to-sky-500 font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:text-white data-[active=true]:text-white'
            : 'text-slate-600 dark:text-slate-400',
        )}
        onClick={onClick}
      >
        {icon}
        <span className={cn('truncate', mobileNavPush && 'sr-only')}>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
