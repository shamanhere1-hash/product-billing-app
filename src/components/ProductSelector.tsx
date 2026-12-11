import { useState, useRef, useEffect } from "react";
import { ChevronsUpDown, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Product } from "@/context/BillingContext";
import { matchesFuzzySubsequence, normalizeSearchText } from "@/lib/utils";

interface ProductSelectorProps {
  products: Product[];
  onSelect: (product: Product) => void;
  /**
   * When true, clicking "Add Product..." reveals only a search bar with no
   * pre-populated/recent product list; matching products appear only after
   * the user types a search query.
   */
  searchOnly?: boolean;
}

export function ProductSelector({
  products,
  onSelect,
  searchOnly = false,
}: ProductSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOnly && open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
      return () => window.clearTimeout(timer);
    }
  }, [searchOnly, open]);

  if (searchOnly) {
    const trimmed = normalizeSearchText(query);
    const matches = trimmed
      ? products.filter((p) => matchesFuzzySubsequence(p.name, trimmed))
      : [];

    if (!open) {
      return (
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpen(true)}
          className="w-full justify-between h-11"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Add Product...
          </span>
          <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      );
    }

    return (
      <div className="rounded-xl border border-input bg-card p-2 space-y-2">
        <div className="relative flex items-center">
          <Search className="absolute left-3 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product by name..."
            autoComplete="off"
            className="w-full pl-9 pr-16 py-2.5 text-base sm:text-sm rounded-lg bg-background border border-input focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="absolute right-9 p-1.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear product search"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setQuery("");
            }}
            className="absolute right-2 p-1.5 text-muted-foreground hover:text-foreground"
            aria-label="Close product search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {trimmed.length > 0 && (
          <div className="max-h-48 overflow-y-auto divide-y divide-border/50 rounded-lg border border-border/60 bg-background">
            {matches.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No product found.
              </p>
            ) : (
              matches.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => {
                    onSelect(product);
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-muted/60 transition-colors"
                >
                  <span className="text-sm font-medium text-foreground truncate pr-2">
                    {product.name}
                  </span>
                  <span className="text-xs font-semibold text-primary shrink-0">
                    ₹{product.price}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  const handleSelect = (currentValue: string) => {
    const product = products.find(
      (p) => p.name.toLowerCase() === currentValue.toLowerCase(),
    );
    if (product) {
      onSelect(product);
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Add Product...
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0">
        <Command
          filter={(value, search) => {
            return matchesFuzzySubsequence(value, search) ? 1 : 0;
          }}
        >
          <CommandInput placeholder="Search product..." />
          <CommandList>
            <CommandEmpty>No product found.</CommandEmpty>
            <CommandGroup>
              {products.map((product) => (
                <CommandItem
                  key={product.id}
                  value={product.name}
                  onSelect={handleSelect}
                >
                  <div className="flex flex-col">
                    <span>{product.name}</span>
                    <span className="text-xs text-muted-foreground">
                      ₹{product.price}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
