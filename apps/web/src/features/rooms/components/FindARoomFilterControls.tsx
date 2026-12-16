import { Icon } from '../../../shared/ui/Icon';

export function AmenityCheckbox({
  amenity,
  checked,
  onToggle,
}: {
  amenity: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink transition-colors duration-100 hover:bg-subtle">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="h-4 w-4 shrink-0 accent-[var(--color-primary)]"
      />
      {amenity}
    </label>
  );
}

export function FilterTag({
  label,
  onRemove,
  removeLabel,
}: {
  label: string;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={removeLabel}
      title={removeLabel}
      className="group/tag inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-mint px-2.5 py-1 text-sm font-medium text-primary-dark transition-[background-color,border-color] duration-150 hover:border-primary hover:bg-primary-strong/10"
    >
      <span className="flex group-hover/tag:hidden">
        <Icon name="check" size={14} />
      </span>
      <span className="hidden group-hover/tag:flex">
        <Icon name="close" size={14} />
      </span>
      {label}
    </button>
  );
}

export function ViewToggle({
  label,
  icon,
  active,
  onClick,
}: {
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors duration-150 ${
        active ? 'bg-mint text-primary-dark' : 'text-gray-ink hover:bg-subtle hover:text-ink'
      }`}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}
