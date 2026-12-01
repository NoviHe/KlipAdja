interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  className = "",
}: Props) {
  return (
    <label
      className={`inline-flex items-center gap-2 select-none ${
        disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"
      } ${className}`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full border transition-colors duration-150 ease-[var(--ease-fluent)] ${
          checked
            ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]"
            : "border-[var(--stroke-strong)] bg-[var(--control-bg)] hover:bg-[var(--control-hover)]"
        }`}
      >
        <span
          className={`inline-block h-3 w-3 transform rounded-full transition-transform duration-150 ease-[var(--ease-fluent)] ${
            checked
              ? "translate-x-[22px] bg-[var(--accent-text)]"
              : "translate-x-[3px] bg-[var(--text-secondary)]"
          }`}
        />
      </button>
      {label && (
        <span className="text-xs font-medium text-[var(--text-primary)]">{label}</span>
      )}
    </label>
  );
}
