import { Order } from "@/context/BillingContext";
import { Package, Clock, CheckCircle2, Receipt } from "lucide-react";
import { format } from "date-fns";

interface OrderCardProps {
  order: Order;
  onSelect?: (order: Order) => void;
  showItems?: boolean;
}

const statusConfig = {
  pending: {
    icon: Clock,
    label: "Pending",
    className: "bg-warning/10 text-warning",
  },
  packed: {
    icon: Package,
    label: "Packed",
    className: "bg-accent/10 text-accent",
  },
  billed: {
    icon: CheckCircle2,
    label: "Billed",
    className: "bg-success/10 text-success",
  },
};

export function OrderCard({
  order,
  onSelect,
  showItems = false,
}: OrderCardProps) {
  // Fall back to the pending style for unknown statuses instead of crashing
  // the whole page (statusConfig has no entry for e.g. "deleted").
  const config =
    statusConfig[order.status as keyof typeof statusConfig] ??
    statusConfig.pending;
  const StatusIcon = config.icon;

  return (
    <div
      className={`bg-card rounded-xl p-4 shadow-sm border border-border animate-fade-in ${onSelect
          ? "cursor-pointer hover:border-primary/30 transition-colors"
          : ""
        }`}
      onClick={() => onSelect?.(order)}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={(e) => {
        if (onSelect && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect(order);
        }
      }}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-muted-foreground" />
            <span className="font-semibold text-foreground">
              {order.orderNumber || order.id}
            </span>
          </div>
          {order.customerName && order.customerName !== "Guest" && (
            <p className="text-sm font-medium text-primary mt-1">
              {order.customerName}
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-0.5">
            {format(new Date(order.createdAt), "MMM d, yyyy • h:mm a")}
          </p>
        </div>
        <div
          className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1 ${config.className}`}
        >
          <StatusIcon className="w-3 h-3" />
          {config.label}
        </div>
      </div>

      {showItems && (
        <div className="space-y-2 mb-3 py-3 border-y border-border">
          {order.items.map((item) => (
            <div key={item.product.id} className="flex justify-between gap-2 text-sm">
              <span
                className={`text-muted-foreground min-w-0 break-words ${item.isOutOfStock ? "line-through decoration-destructive" : ""}`}
              >
                {item.product.name} {item.isOutOfStock ? "" : `× ${item.quantity}`}
              </span>
              <span className="font-medium text-foreground">
                {item.isOutOfStock ? (
                  <span className="text-destructive font-medium text-xs">
                    Stock Out
                  </span>
                ) : (
                  `₹${(item.overriddenPrice ?? item.product.price) * item.quantity}`
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          {order.items.length} item{order.items.length > 1 ? "s" : ""}
        </span>
        <span className="font-bold text-lg text-primary">₹{order.total}</span>
      </div>
    </div>
  );
}
