import { Field, SelectInput, TextInput } from '../../../shared/ui/Field';
import { STATUS_FILTERS, type StatusFilter } from '../boarders';
import type { LandlordProperty } from '@haven-space/contracts/landlord';

export function BoarderFilters({
  effectivePropertyId,
  setPropertyId,
  propertyList,
  search,
  setSearch,
  statusFilter,
  setStatusFilter,
}: {
  effectivePropertyId: string;
  setPropertyId: (id: string) => void;
  propertyList: LandlordProperty[];
  search: string;
  setSearch: (search: string) => void;
  statusFilter: StatusFilter;
  setStatusFilter: (filter: StatusFilter) => void;
}) {
  return (
    <div className="mb-5 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,16rem)_minmax(0,18rem)_auto]">
      <Field label="Property" htmlFor="propertyId">
        <SelectInput
          id="propertyId"
          value={effectivePropertyId}
          onChange={e => setPropertyId(e.target.value)}
        >
          {propertyList.length === 0 ? <option value="">Loading properties…</option> : null}
          {propertyList.map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectInput>
      </Field>
      <Field label="Search" htmlFor="boarder-search">
        <TextInput
          id="boarder-search"
          type="search"
          placeholder="Name, email or room"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </Field>
      <div
        role="group"
        aria-label="Filter boarders by status"
        className="flex h-10 items-center gap-0.5 self-end rounded-lg border border-border bg-subtle/80 p-0.5 sm:col-span-2 sm:w-fit lg:col-span-1"
      >
        {STATUS_FILTERS.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={statusFilter === option.value}
            onClick={() => setStatusFilter(option.value)}
            className={`inline-flex h-full flex-1 items-center justify-center rounded-md px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-150 ${
              statusFilter === option.value
                ? 'bg-surface text-ink shadow-card'
                : 'text-gray-ink hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
