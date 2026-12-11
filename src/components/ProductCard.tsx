import { Product } from "@/context/BillingContext";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface ProductCardProps {
  product: Product;
  onAdd: (product: Product) => void;
  onDecrease?: (product: Product) => void;
  quantity?: number;
}

export function ProductCard({
  product,
  onAdd,
  onDecrease,
  quantity = 0,
}: ProductCardProps) {
  const [isClicked, setIsClicked] = useState(false);

  const triggerFeedback = (nextQuantity: number) => {
    setIsClicked(true);
    if (navigator.vibrate) {
      navigator.vibrate(10);
    }
    setTimeout(() => setIsClicked(false), 300);

    toast.success(`${product.name} added`, {
      description: `Quantity: ${nextQuantity}`,
      duration: 2000,
      position: "bottom-center",
    });
  };

  const handleClick = () => {
    onAdd(product);
    triggerFeedback(quantity + 1);
  };

  const handleIncrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    onAdd(product);
    triggerFeedback(quantity + 1);
  };

  const handleDecrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (quantity <= 0) return;
    if (navigator.vibrate) {
      navigator.vibrate(10);
    }
    onDecrease?.(product);
  };

  return (
    <div
      className={`product-card animate-fade-in group relative overflow-visible transition-all duration-200
        ${quantity > 0 ? "border-[#10b981] ring-1 ring-[#10b981]" : ""}
        ${isClicked ? "bg-[#10b981]/10 scale-95" : "hover:scale-[1.02]"}
      `}
      onClick={handleClick}
    >
      {/* Quantity Badge */}
      {quantity > 0 && (
        <div className="absolute -top-2 -right-2 z-10 w-6 h-6 rounded-full bg-[#10b981] text-white flex items-center justify-center text-xs font-bold shadow-sm border-2 border-background animate-scale-in">
          {quantity > 99 ? "99+" : quantity}
        </div>
      )}

      <div className="flex flex-col h-full">
        <div className="flex-1">
          <h3 className="font-medium text-foreground text-sm md:text-base line-clamp-2 mb-1">
            {product.name}
          </h3>
          <p className="text-xs text-muted-foreground">{product.category}</p>
        </div>
        <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-border">
          <span className="font-bold text-primary text-lg">
            ₹{product.price}
          </span>
          {quantity > 0 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleDecrement}
                className="w-9 h-9 rounded-full flex items-center justify-center bg-[#10b981]/15 text-[#10b981] hover:bg-[#10b981] hover:text-white transition-colors duration-150"
                aria-label={`Decrease ${product.name} quantity`}
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleIncrement}
                className="w-9 h-9 rounded-full flex items-center justify-center bg-[#10b981] text-white hover:opacity-90 transition-colors duration-150"
                aria-label={`Increase ${product.name} quantity`}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleIncrement}
              className="quantity-btn transition-all duration-200 opacity-0 group-hover:opacity-100 rotate-90"
              aria-label={`Add ${product.name}`}
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
