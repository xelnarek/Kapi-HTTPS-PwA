import { Search, X } from 'lucide-react';

interface DatabaseSearchBarProps {
  value: string;
  onChange: (value: string) => void;
}

export function DatabaseSearchBar({ value, onChange }: DatabaseSearchBarProps) {
  return (
    <div className="relative">
      <Search
        className="w-4 h-4 text-[#8896AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Szukaj po AWB, sektorze, statusie lub dacie…"
        aria-label="Szukaj paczek"
        className="w-full min-h-[44px] pl-9 pr-10 rounded-xl bg-[#0F1318] border border-[#26303D] focus:border-[#6B9EC8] outline-none text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Wyczyść wyszukiwanie"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
