import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '../ui/drawer';
import { cn } from '../ui/utils';
import {
  ASSIGNMENT_OPTIONS,
  COURIER_SEARCH_FIELD_OPTIONS,
  DOCUMENT_OPTIONS,
  SEARCH_FIELD_OPTIONS,
  STATUS_OPTIONS,
  type AssignmentFilter,
  type CourierSearchFieldOption,
  type DocumentFilterOption,
  type SearchFieldOption,
  type StatusFilterOption,
} from './dashboardFilters';

type RideshareProps = {
  variant?: 'rideshare';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignment: AssignmentFilter;
  statuses: StatusFilterOption[];
  documents: DocumentFilterOption[];
  searchField: SearchFieldOption;
  onAssignmentChange: (value: AssignmentFilter) => void;
  onStatusesChange: (value: StatusFilterOption[]) => void;
  onDocumentsChange: (value: DocumentFilterOption[]) => void;
  onSearchFieldChange: (value: SearchFieldOption) => void;
  onReset: () => void;
};

type DeliveryProps = {
  variant: 'delivery';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignment: AssignmentFilter;
  statuses: StatusFilterOption[];
  documents: DocumentFilterOption[];
  searchField: CourierSearchFieldOption;
  onAssignmentChange: (value: AssignmentFilter) => void;
  onStatusesChange: (value: StatusFilterOption[]) => void;
  onDocumentsChange: (value: DocumentFilterOption[]) => void;
  onSearchFieldChange: (value: CourierSearchFieldOption) => void;
  onReset: () => void;
};

type Props = RideshareProps | DeliveryProps;

function toggleInList<T extends string>(list: T[], value: T, all: readonly T[]): T[] {
  const has = list.includes(value);
  if (has) {
    const next = list.filter((v) => v !== value);
    return next.length > 0 ? next : [...all];
  }
  return [...list, value];
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[14px] font-semibold text-[#0b1026]">{title}</h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function OptionRow({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex min-h-12 items-center gap-1.5 rounded-full border-[1.5px] px-4 text-left text-[15px] transition-colors',
        selected ? 'border-transparent bg-indigo-600 text-white' : 'border-[#d7dbe8] bg-white text-[#0b1026]',
      )}
      aria-pressed={selected}
      onClick={onClick}
    >
      {selected ? <Check className="h-4 w-4" aria-hidden /> : null}
      <span className="font-medium">{label}</span>
    </button>
  );
}

function CheckRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="flex min-h-12 w-full items-center justify-between rounded-[14px] px-1 text-left text-[15px]"
      onClick={onToggle}
    >
      <span className="font-medium text-slate-800">{label}</span>
      <Checkbox checked={checked} tabIndex={-1} className="pointer-events-none h-6 w-6 rounded-[8px] data-[state=checked]:border-indigo-600 data-[state=checked]:bg-indigo-600" aria-hidden />
    </button>
  );
}

/** Bottom-sheet filter panel — mobile Dashboard only. */
export function DashboardMobileFiltersDrawer(props: Props) {
  const {
    open,
    onOpenChange,
    assignment,
    statuses,
    documents,
    searchField,
    onAssignmentChange,
    onStatusesChange,
    onDocumentsChange,
    onReset,
  } = props;
  const isDelivery = props.variant === 'delivery';
  const searchOptions = isDelivery ? COURIER_SEARCH_FIELD_OPTIONS : SEARCH_FIELD_OPTIONS;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="md:hidden">
        <DrawerHeader className="border-b border-slate-100 text-left">
          <DrawerTitle>Filters</DrawerTitle>
        </DrawerHeader>

        <div className="max-h-[60vh] space-y-5 overflow-y-auto px-4 py-4">
          <Section title="Search by">
            {searchOptions.map((opt) => (
              <OptionRow
                key={opt}
                label={opt}
                selected={searchField === opt}
                onClick={() => {
                  if (isDelivery) {
                    if (opt === 'Name' || opt === 'Phone' || opt === 'Email') {
                      props.onSearchFieldChange(opt);
                    }
                  } else if (opt === 'Number plate' || opt === 'Vehicle ID' || opt === 'VIN') {
                    props.onSearchFieldChange(opt);
                  }
                }}
              />
            ))}
          </Section>

          <Section title="Assignment">
            {ASSIGNMENT_OPTIONS.map((opt) => (
              <OptionRow
                key={opt}
                label={opt}
                selected={assignment === opt}
                onClick={() => onAssignmentChange(assignment === opt ? null : opt)}
              />
            ))}
          </Section>

          <Section title="Status">
            {STATUS_OPTIONS.map((opt) => (
              <CheckRow
                key={opt}
                label={opt}
                checked={statuses.includes(opt)}
                onToggle={() => onStatusesChange(toggleInList(statuses, opt, STATUS_OPTIONS))}
              />
            ))}
          </Section>

          <Section title="Documents">
            {DOCUMENT_OPTIONS.map((opt) => (
              <CheckRow
                key={opt}
                label={opt}
                checked={documents.includes(opt)}
                onToggle={() => onDocumentsChange(toggleInList(documents, opt, DOCUMENT_OPTIONS))}
              />
            ))}
          </Section>
        </div>

        <DrawerFooter className="border-t border-slate-100 safe-b">
          <Button
            type="button"
            variant="outline"
            className="h-12 rounded-[14px] border-[1.5px] text-[15px] font-semibold"
            onClick={() => {
              onReset();
            }}
          >
            Reset filters
          </Button>
          <DrawerClose asChild>
            <Button type="button" className="h-12 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-[15px] font-semibold text-white">
              Done
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
