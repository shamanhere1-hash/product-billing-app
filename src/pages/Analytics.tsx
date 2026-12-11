import { useState, useMemo, useRef, useEffect } from "react";
import { BackButton } from "@/components/BackButton";
import { PinDialog } from "@/components/PinDialog";
import { useAuth } from "@/hooks/useAuth";
import { useBilling, Order, CartItem, Product } from "@/context/BillingContext";
import { toast } from "sonner";
import { matchesFuzzySubsequence } from "@/lib/utils";
import {
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Loader2,
  TrendingUp,
  Package,
  Trophy,
  X,
  BarChart3,
  Receipt,
  Calendar as CalendarIcon,
  User,
  Clock,
  Search,
  Printer,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  format,
  startOfWeek,
  endOfWeek,
  isWithinInterval,
  startOfMonth,
  endOfMonth,
  isSameDay,
  isSameMonth,
  addMonths,
  subMonths,
  getDay,
  getDaysInMonth,
} from "date-fns";

// ─── Types ────────────────────────────────────────────────────────

type AnalyticsMode = "analytics" | "summary";

interface ProductSales {
  name: string;
  quantity: number;
  revenue: number;
}

interface DayBucket {
  profit: number;
  revenue: number;
  cost: number;
  orders: Order[];
}

interface AnalyticsProps {
  initialMode?: AnalyticsMode;
}

const MODE_STORAGE_KEY = "ph_supplies_analytics_mode";

// ─── Profit & Color Helpers ───────────────────────────────────────

function calcItemProfit(item: CartItem, costPrice: number): number {
  if (item.isOutOfStock) return 0;
  const sellingPrice = item.overriddenPrice ?? item.product.price;
  const cp = costPrice || 0;
  return (sellingPrice - cp) * item.quantity;
}

function calcOrderProfit(
  order: Order,
  productMap: Map<string, Product>,
): number {
  return order.items.reduce((sum, item) => {
    const product = productMap.get(item.product.id);
    const costPrice = product?.costPrice ?? 0;
    return sum + calcItemProfit(item, costPrice);
  }, 0);
}

function calcOrderCost(
  order: Order,
  productMap: Map<string, Product>,
): number {
  return order.items.reduce((sum, item) => {
    if (item.isOutOfStock) return sum;
    const product = productMap.get(item.product.id);
    const costPrice = product?.costPrice ?? 0;
    return sum + costPrice * item.quantity;
  }, 0);
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 2,
});

const inrExactFormatter = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatINR(val: number): string {
  const safe = Math.abs(val) < 1e-9 ? 0 : val;
  return `₹${inrFormatter.format(safe)}`;
}

function formatINRExact(val: number): string {
  const safe = Math.abs(val) < 1e-9 ? 0 : val;
  return `₹${inrExactFormatter.format(safe)}`;
}

/**
 * Five-state dark-green scale for Summary Mode (0 bills = neutral light grey,
 * 1-2 = dark green, 3-5 = darker, 6-10 = deeper, 11+ = deepest).
 */
function getSummaryGreenColor(billCount: number): string | undefined {
  if (billCount <= 0) return undefined;
  if (billCount <= 2) return "#15803d";
  if (billCount <= 5) return "#166534";
  if (billCount <= 10) return "#14532d";
  return "#052e16";
}

function loadSavedMode(initialMode?: AnalyticsMode): AnalyticsMode {
  if (initialMode) return initialMode;
  try {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    if (stored === "analytics" || stored === "summary") return stored;
  } catch {
    /* ignore storage errors */
  }
  return "analytics";
}

// ─── Component ────────────────────────────────────────────────────

export default function Analytics({ initialMode }: AnalyticsProps) {
  const { verifyCostSettingsPin } = useAuth();
  const { orders, products, updateProduct, loading } = useBilling();

  // Persisted two-mode state
  const [mode, setMode] = useState<AnalyticsMode>(() => loadSavedMode(initialMode));

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      /* ignore storage errors */
    }
  }, [mode]);

  // Shared calendar & selection state (preserved across mode switches)
  const [currentMonth, setCurrentMonth] = useState<Date>(() => new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);
  const [selectedBill, setSelectedBill] = useState<Order | null>(null);

  // Analytics sub-tab & Cost Price Settings state
  const [activeTab, setActiveTab] = useState<"calendar" | "products">("calendar");
  const [productsFilter, setProductsFilter] = useState<"today" | "week" | "month">("today");
  const [showCostPinDialog, setShowCostPinDialog] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [costPriceEdits, setCostPriceEdits] = useState<Record<string, string>>({});
  const [isSavingCosts, setIsSavingCosts] = useState(false);
  const savingCostsRef = useRef(false);

  // Shared search state
  const [searchTerm, setSearchTerm] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const calendarSectionRef = useRef<HTMLDivElement>(null);

  // ─── Product map & Valid (billed) orders ────────────────────────
  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const billedOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status === "billed")
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [orders],
  );

  // ─── Today & Daily Buckets ─────────────────────────────────────
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const today = useMemo(() => new Date(`${todayKey}T00:00:00`), [todayKey]);

  const dailyMap = useMemo(() => {
    const map = new Map<string, DayBucket>();
    billedOrders.forEach((order) => {
      const dateKey = format(new Date(order.createdAt), "yyyy-MM-dd");
      const profit = calcOrderProfit(order, productMap);
      const cost = calcOrderCost(order, productMap);
      const revenue = Number(order.total);
      const existing = map.get(dateKey);
      if (existing) {
        existing.profit += profit;
        existing.revenue += revenue;
        existing.cost += cost;
        existing.orders.push(order);
      } else {
        map.set(dateKey, { profit, revenue, cost, orders: [order] });
      }
    });
    return map;
  }, [billedOrders, productMap]);

  // ─── Summary Card Metrics (Both Modes) ─────────────────────────
  const todayBucket = dailyMap.get(todayKey);
  const todayProfit = todayBucket?.profit ?? 0;
  const todayBillCount = todayBucket?.orders.length ?? 0;

  const { thisMonthProfit, thisMonthBillCount } = useMemo(() => {
    let profitSum = 0;
    let billSum = 0;
    const mStart = startOfMonth(today);
    const mEnd = endOfMonth(today);
    dailyMap.forEach((val, key) => {
      const d = new Date(`${key}T00:00:00`);
      if (d >= mStart && d <= mEnd) {
        profitSum += val.profit;
        billSum += val.orders.length;
      }
    });
    return { thisMonthProfit: profitSum, thisMonthBillCount: billSum };
  }, [dailyMap, today]);

  // Displayed month totals (shown when no specific day is selected)
  const displayedMonthStats = useMemo(() => {
    let profitSum = 0;
    let revenueSum = 0;
    let billSum = 0;
    dailyMap.forEach((val, key) => {
      const d = new Date(`${key}T00:00:00`);
      if (isSameMonth(d, currentMonth)) {
        profitSum += val.profit;
        revenueSum += val.revenue;
        billSum += val.orders.length;
      }
    });
    return { profit: profitSum, revenue: revenueSum, bills: billSum };
  }, [dailyMap, currentMonth]);

  // Best Day across all recorded billing activity (tie-break: most recent date)
  const bestProfitDay = useMemo(() => {
    let best: { date: string; profit: number } | null = null;
    dailyMap.forEach((val, key) => {
      if (
        !best ||
        val.profit > best.profit ||
        (val.profit === best.profit && key > best.date)
      ) {
        best = { date: key, profit: val.profit };
      }
    });
    return best;
  }, [dailyMap]);

  const bestBillsDay = useMemo(() => {
    let best: { date: string; count: number } | null = null;
    dailyMap.forEach((val, key) => {
      const count = val.orders.length;
      if (
        count > 0 &&
        (!best || count > best.count || (count === best.count && key > best.date))
      ) {
        best = { date: key, count };
      }
    });
    return best;
  }, [dailyMap]);

  // ─── Search Filtering & Calendar Highlighting ──────────────────
  const cleanedSearch = searchTerm.trim().replace(/\s+/g, " ").toLowerCase();
  const isSearching = cleanedSearch.length > 0;

  const matchingOrders = useMemo(() => {
    if (!isSearching) return [];
    return billedOrders.filter((order) => {
      const nameTarget = (order.customerName || "").trim().toLowerCase();
      const numTarget = (order.orderNumber || "").trim().toLowerCase();
      const productTarget = order.items.some((item) =>
        matchesFuzzySubsequence(item.product.name, searchTerm),
      );
      return (
        nameTarget.includes(cleanedSearch) ||
        numTarget.includes(cleanedSearch) ||
        productTarget
      );
    });
  }, [billedOrders, cleanedSearch, isSearching]);

  const matchingDateKeys = useMemo(() => {
    const keys: string[] = [];
    const seen = new Set<string>();
    matchingOrders.forEach((o) => {
      const k = format(new Date(o.createdAt), "yyyy-MM-dd");
      if (!seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    });
    return keys; // already newest-first because billedOrders is sorted newest-first
  }, [matchingOrders]);

  const matchingDateSet = useMemo(
    () => new Set(matchingDateKeys),
    [matchingDateKeys],
  );

  // Auto-navigate & select the most recent matching date when search changes
  useEffect(() => {
    if (!isSearching) return;
    if (matchingDateKeys.length > 0) {
      const firstKey = matchingDateKeys[0];
      const firstDate = new Date(`${firstKey}T00:00:00`);
      setCurrentMonth(firstDate);
      setSelectedDay(firstDate);
      setExpandedBillId(null);
      setActiveTab("calendar");
    }
  }, [cleanedSearch, isSearching, matchingDateKeys]);

  const activeMatchIndex = useMemo(() => {
    if (!selectedDay || matchingDateKeys.length === 0) return -1;
    return matchingDateKeys.indexOf(format(selectedDay, "yyyy-MM-dd"));
  }, [selectedDay, matchingDateKeys]);

  const jumpToMatchIndex = (idx: number) => {
    if (matchingDateKeys.length === 0) return;
    const wrapped =
      ((idx % matchingDateKeys.length) + matchingDateKeys.length) %
      matchingDateKeys.length;
    const target = new Date(`${matchingDateKeys[wrapped]}T00:00:00`);
    setCurrentMonth(target);
    setSelectedDay(target);
    setExpandedBillId(null);
  };

  // ─── Calendar Grid ─────────────────────────────────────────────
  const monthStart = startOfMonth(currentMonth);
  const daysInMonth = getDaysInMonth(currentMonth);
  const firstDayOfWeek = getDay(monthStart);

  const calendarDays = useMemo(() => {
    const days: (Date | null)[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) days.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      days.push(
        new Date(currentMonth.getFullYear(), currentMonth.getMonth(), d),
      );
    }
    return days;
  }, [currentMonth, daysInMonth, firstDayOfWeek]);

  const maxProfitInMonth = useMemo(() => {
    let max = 0;
    calendarDays.forEach((day) => {
      if (!day) return;
      const key = format(day, "yyyy-MM-dd");
      const dp = dailyMap.get(key);
      if (dp && dp.profit > max) max = dp.profit;
    });
    return max;
  }, [calendarDays, dailyMap]);

  const getProfitGreenStyle = (profit: number): string | undefined => {
    if (profit <= 0 || maxProfitInMonth <= 0) return undefined;
    const ratio = profit / maxProfitInMonth;
    const lightness = 85 - ratio * 55;
    return `hsl(142, 76%, ${lightness}%)`;
  };

  // ─── Selected Day Data ─────────────────────────────────────────
  const selectedDayKey = selectedDay ? format(selectedDay, "yyyy-MM-dd") : null;
  const selectedDayData = selectedDayKey ? dailyMap.get(selectedDayKey) : null;

  const displayedDayOrders = useMemo(() => {
    if (!selectedDayData) return [];
    if (!isSearching) return selectedDayData.orders;
    const matchIds = new Set(matchingOrders.map((m) => m.id));
    const filtered = selectedDayData.orders.filter((o) => matchIds.has(o.id));
    return filtered.length > 0 ? filtered : selectedDayData.orders;
  }, [selectedDayData, isSearching, matchingOrders]);

  // ─── Products Tab Helpers ──────────────────────────────────────
  const filteredProductSales = useMemo(() => {
    let ordersData: Order[];
    if (productsFilter === "today") {
      ordersData = billedOrders.filter(
        (o) => format(new Date(o.createdAt), "yyyy-MM-dd") === todayKey,
      );
    } else if (productsFilter === "week") {
      const ws = startOfWeek(today, { weekStartsOn: 1 });
      const we = endOfWeek(today, { weekStartsOn: 1 });
      ordersData = billedOrders.filter((o) =>
        isWithinInterval(new Date(o.createdAt), { start: ws, end: we }),
      );
    } else {
      const ms = startOfMonth(today);
      const me = endOfMonth(today);
      ordersData = billedOrders.filter((o) =>
        isWithinInterval(new Date(o.createdAt), { start: ms, end: me }),
      );
    }

    const salesMap = new Map<string, ProductSales>();
    ordersData.forEach((bill) => {
      if (Array.isArray(bill.items)) {
        bill.items.forEach((item) => {
          const price = item.overriddenPrice ?? item.product.price;
          const existing = salesMap.get(item.product.name);
          if (existing) {
            existing.quantity += item.quantity;
            existing.revenue += price * item.quantity;
          } else {
            salesMap.set(item.product.name, {
              name: item.product.name,
              quantity: item.quantity,
              revenue: price * item.quantity,
            });
          }
        });
      }
    });
    return Array.from(salesMap.values()).sort((a, b) => b.quantity - a.quantity);
  }, [billedOrders, productsFilter, today, todayKey]);

  // ─── Summary Card & Calendar Navigation Handlers ───────────────
  const focusCalendar = () => {
    setActiveTab("calendar");
    calendarSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const handleTodayClick = () => {
    setCurrentMonth(today);
    setSelectedDay(today);
    setExpandedBillId(null);
    focusCalendar();
  };

  const handleThisMonthClick = () => {
    setCurrentMonth(today);
    setSelectedDay(null);
    setExpandedBillId(null);
    focusCalendar();
  };

  const handleBestDayClick = () => {
    const best = mode === "analytics" ? bestProfitDay : bestBillsDay;
    if (!best) {
      toast.info("No billing activity found yet");
      return;
    }
    const target = new Date(`${best.date}T00:00:00`);
    setCurrentMonth(target);
    setSelectedDay(target);
    setExpandedBillId(null);
    focusCalendar();
  };

  // ─── Cost Price Settings Handlers ──────────────────────────────
  const openSettings = () => setShowCostPinDialog(true);

  const onCostPinSuccess = () => {
    setShowCostPinDialog(false);
    const edits: Record<string, string> = {};
    products.forEach((p) => {
      edits[p.id] = p.costPrice.toString();
    });
    setCostPriceEdits(edits);
    setShowSettings(true);
  };

  const saveCostPrices = async () => {
    if (savingCostsRef.current) return;
    savingCostsRef.current = true;
    setIsSavingCosts(true);
    let changed = 0;
    let failed = 0;
    try {
      for (const product of products) {
        const raw = (costPriceEdits[product.id] ?? "").trim();
        const newVal = raw === "" ? 0 : parseFloat(raw);
        if (!isNaN(newVal) && newVal >= 0 && newVal !== product.costPrice) {
          const ok = await updateProduct(product.id, {
            name: product.name,
            price: product.price,
            costPrice: newVal,
            category: product.category,
          });
          if (ok) changed++;
          else failed++;
        }
      }
      if (failed > 0) {
        toast.error(`Failed to update ${failed} product${failed > 1 ? "s" : ""}`);
      } else {
        setShowSettings(false);
        if (changed > 0) {
          toast.success(
            `Updated cost prices for ${changed} product${changed > 1 ? "s" : ""}`,
          );
        } else {
          toast.info("No changes to save");
        }
      }
    } finally {
      savingCostsRef.current = false;
      setIsSavingCosts(false);
    }
  };

  const handleCostPinSubmit = async (pin: string) =>
    await verifyCostSettingsPin(pin);

  // ─── Rank badge color helper ───────────────────────────────────
  const getRankStyle = (rank: number) => {
    if (rank === 1) return "bg-amber-500/20 text-amber-500";
    if (rank === 2) return "bg-zinc-400/20 text-zinc-400";
    if (rank === 3) return "bg-orange-500/20 text-orange-500";
    return "bg-primary/10 text-primary";
  };

  // ─── Bill Print Handler ────────────────────────────────────────
  const handlePrintBill = (bill: Order) => {
    const safeName =
      (bill.customerName || "Guest").trim().replace(/\s+/g, "_") || "Bill";
    const originalTitle = document.title;
    document.title = safeName;
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 100);
  };

  // ─── Render ────────────────────────────────────────────────────
  return (
    <div className="page-container">
      {/* Printable Receipt View (only visible when printing a selected bill) */}
      {selectedBill && (
        <div className="hidden print:block bill-container max-w-2xl mx-auto">
          <div className="text-center border-b border-dashed border-border pb-4 mb-4">
            <h2 className="text-xl font-bold text-foreground">PH SUPPLIES</h2>
            <p className="text-sm text-muted-foreground">Invoice Receipt</p>
          </div>

          <div className="space-y-2 text-sm mb-4">
            {selectedBill.customerName &&
              selectedBill.customerName !== "Guest" && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Customer:</span>
                  <span className="font-medium">
                    {selectedBill.customerName}
                  </span>
                </div>
              )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Order ID:</span>
              <span className="font-medium">
                {selectedBill.orderNumber || selectedBill.id}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Date:</span>
              <span className="font-medium">
                {format(new Date(selectedBill.createdAt), "dd/MM/yyyy")}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Time:</span>
              <span className="font-medium">
                {format(new Date(selectedBill.createdAt), "hh:mm a")}
              </span>
            </div>
          </div>

          <div className="border-t border-dashed border-border pt-4 mb-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="text-left pb-2">Item</th>
                  <th className="text-center pb-2">Qty</th>
                  <th className="text-right pb-2">Price</th>
                  <th className="text-right pb-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {selectedBill.items.map((item, idx) => (
                  <tr
                    key={idx}
                    className="border-b border-border/50 last:border-0"
                  >
                    <td className="py-2 text-foreground">
                      <span
                        className={
                          item.isOutOfStock
                            ? "line-through decoration-destructive text-muted-foreground"
                            : ""
                        }
                      >
                        {item.product.name}
                      </span>
                    </td>
                    <td className="py-2 text-center text-muted-foreground">
                      {item.quantity}
                    </td>
                    {item.isOutOfStock ? (
                      <td colSpan={2} className="py-2 text-right">
                        <span className="text-destructive font-medium text-xs">
                          Stock Out
                        </span>
                      </td>
                    ) : (
                      <>
                        <td className="py-2 text-right text-muted-foreground">
                          {formatINR(item.overriddenPrice ?? item.product.price)}
                        </td>
                        <td className="py-2 text-right font-medium text-foreground">
                          {formatINRExact(
                            (item.overriddenPrice ?? item.product.price) *
                              item.quantity,
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-dashed border-border pt-4">
            <div className="flex justify-between items-center text-lg font-bold">
              <span>TOTAL</span>
              <span className="text-primary">
                {formatINRExact(selectedBill.total)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main Screen Content */}
      <div className={selectedBill ? "print:hidden" : ""}>
        {/* Page Header */}
        <div className="page-header flex items-center justify-between no-print">
          <div className="flex items-center gap-3">
            <BackButton />
            <h1 className="page-title mb-0">Analytics</h1>
          </div>
          {mode === "analytics" && (
            <button
              type="button"
              onClick={openSettings}
              className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors"
              title="Cost Price Settings"
              aria-label="Cost Price Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5 pb-10">
            {/* ═══════ Two-Mode Segmented Toggle ═══════ */}
            <div
              role="tablist"
              aria-label="Analytics View Mode"
              className="bg-secondary/60 p-1 rounded-xl flex gap-1 border border-border/60"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "analytics"}
                onClick={() => setMode("analytics")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                  mode === "analytics"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                Analytics Mode
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "summary"}
                onClick={() => setMode("summary")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                  mode === "summary"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Receipt className="w-4 h-4" />
                Summary Mode
              </button>
            </div>

            {/* ═══════ 3 Clickable Summary Cards ═══════ */}
            {mode === "analytics" ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleTodayClick}
                  className="bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    Today's Profit
                  </p>
                  <p className="text-base sm:text-lg font-bold text-green-600 dark:text-green-500 tabular-nums break-words max-w-full leading-tight">
                    {formatINR(todayProfit)}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={handleThisMonthClick}
                  className="bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    This Month
                  </p>
                  <p className="text-base sm:text-lg font-bold text-green-600 dark:text-green-500 tabular-nums break-words max-w-full leading-tight">
                    {formatINR(thisMonthProfit)}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={handleBestDayClick}
                  className="col-span-2 sm:col-span-1 bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    Best Day
                  </p>
                  {bestProfitDay ? (
                    <>
                      <p className="text-base sm:text-lg font-bold text-amber-500 tabular-nums break-words max-w-full leading-tight">
                        {formatINR(bestProfitDay.profit)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {format(
                          new Date(`${bestProfitDay.date}T00:00:00`),
                          "dd MMM",
                        )}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">—</p>
                  )}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleTodayClick}
                  className="bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    Today's Bills
                  </p>
                  <p className="text-base sm:text-lg font-bold text-primary tabular-nums">
                    {todayBillCount}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={handleThisMonthClick}
                  className="bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    This Month
                  </p>
                  <p className="text-base sm:text-lg font-bold text-primary tabular-nums">
                    {thisMonthBillCount}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={handleBestDayClick}
                  className="col-span-2 sm:col-span-1 bg-card rounded-xl border border-border p-3.5 sm:p-4 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer min-w-0 flex flex-col items-center justify-center gap-1"
                >
                  <p className="text-xs text-muted-foreground">
                    Best Day
                  </p>
                  {bestBillsDay ? (
                    <>
                      <p className="text-base sm:text-lg font-bold text-amber-500 tabular-nums">
                        {bestBillsDay.count} {bestBillsDay.count === 1 ? "bill" : "bills"}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {format(
                          new Date(`${bestBillsDay.date}T00:00:00`),
                          "dd MMM",
                        )}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">—</p>
                  )}
                </button>
              </div>
            )}

            {/* Analytics Mode Sub-Tabs (Calendar | Products) */}
            {mode === "analytics" && (
              <div className="bg-secondary/50 p-1 rounded-xl flex">
                <button
                  type="button"
                  onClick={() => setActiveTab("calendar")}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 min-h-[42px] rounded-lg text-sm font-medium transition-all ${
                    activeTab === "calendar"
                      ? "bg-card shadow-sm text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <TrendingUp className="w-4 h-4" />
                  Profit Calendar
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("products")}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 min-h-[42px] rounded-lg text-sm font-medium transition-all ${
                    activeTab === "products"
                      ? "bg-card shadow-sm text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <Package className="w-4 h-4" />
                  Products
                </button>
              </div>
            )}

            {/* ═══════ Shared Calendar + Shared Search ═══════ */}
            {(mode === "summary" || activeTab === "calendar") && (
              <div ref={calendarSectionRef} className="space-y-4">
                {/* Top Calendar Bar: Heading on left, Search on top-right (desktop) */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-5 h-5 text-primary shrink-0" />
                    <h2 className="text-base sm:text-lg font-semibold text-foreground">
                      {mode === "analytics" ? "Profit Calendar" : "Billing Calendar"}
                    </h2>
                  </div>

                  {/* Shared Search Bar */}
                  <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      placeholder="Search customer, bill #, item..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full pl-9 pr-9 py-2.5 text-base sm:text-sm rounded-xl bg-card border border-input focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm("");
                          searchInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
                        aria-label="Clear search"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Search Match Status & Date Navigator */}
                {isSearching && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2.5 text-sm">
                    {matchingOrders.length === 0 ? (
                      <span className="text-muted-foreground">
                        No matching bills found for "{searchTerm.trim()}".
                      </span>
                    ) : (
                      <>
                        <span className="font-medium text-foreground">
                          {matchingOrders.length}{" "}
                          {matchingOrders.length === 1 ? "bill" : "bills"} across{" "}
                          {matchingDateKeys.length}{" "}
                          {matchingDateKeys.length === 1 ? "day" : "days"}
                        </span>
                        {matchingDateKeys.length > 1 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                jumpToMatchIndex(
                                  activeMatchIndex <= 0
                                    ? matchingDateKeys.length - 1
                                    : activeMatchIndex - 1,
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-card border border-border text-xs font-medium hover:bg-muted transition-colors"
                            >
                              Prev Date
                            </button>
                            <span className="text-xs text-muted-foreground px-1">
                              {activeMatchIndex >= 0 ? activeMatchIndex + 1 : 1}/
                              {matchingDateKeys.length}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                jumpToMatchIndex(
                                  activeMatchIndex < 0 ? 0 : activeMatchIndex + 1,
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-card border border-border text-xs font-medium hover:bg-muted transition-colors"
                            >
                              Next Date
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* ONE SHARED CALENDAR CARD */}
                <div className="bg-card rounded-xl border border-border p-3.5 sm:p-4">
                  {/* Month navigator + Today & Clear buttons */}
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
                        className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-secondary transition-colors"
                        aria-label="Previous month"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <h3 className="text-base sm:text-lg font-semibold text-foreground min-w-[125px] sm:min-w-[150px] text-center">
                        {format(currentMonth, "MMMM yyyy")}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
                        className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-secondary transition-colors"
                        aria-label="Next month"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleTodayClick}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors"
                      >
                        Today
                      </button>
                      {selectedDay && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDay(null);
                            setExpandedBillId(null);
                          }}
                          className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-secondary text-secondary-foreground text-xs font-medium hover:bg-secondary/80 transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Weekday header */}
                  <div className="grid grid-cols-7 gap-1 mb-1">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                      (d) => (
                        <div
                          key={d}
                          className="text-center text-xs font-medium text-muted-foreground py-1"
                        >
                          {d}
                        </div>
                      ),
                    )}
                  </div>

                  {/* Day cells */}
                  <div className="grid grid-cols-7 gap-1">
                    {calendarDays.map((day, idx) => {
                      if (!day) {
                        return (
                          <div key={`empty-${idx}`} className="aspect-square" />
                        );
                      }

                      const dateKey = format(day, "yyyy-MM-dd");
                      const dayData = dailyMap.get(dateKey);
                      const profit = dayData?.profit ?? 0;
                      const billCount = dayData?.orders.length ?? 0;
                      const isToday = isSameDay(day, today);
                      const isSelected =
                        selectedDay !== null && isSameDay(day, selectedDay);
                      const isSearchMatch =
                        isSearching && matchingDateSet.has(dateKey);

                      const hasActivity =
                        mode === "analytics" ? profit > 0 : billCount > 0;

                      const cellBg =
                        mode === "analytics"
                          ? getProfitGreenStyle(profit)
                          : getSummaryGreenColor(billCount);

                      // Search highlighting uses a distinct amber ring + dot without
                      // overwriting the underlying profit/bill-count background color.
                      const ringClass = isSearchMatch
                        ? isSelected
                          ? "ring-2 ring-amber-500 ring-offset-2"
                          : "ring-2 ring-amber-400 ring-offset-1"
                        : isSelected
                          ? "ring-2 ring-primary ring-offset-1"
                          : "";

                      return (
                        <button
                          type="button"
                          key={dateKey}
                          onClick={() => {
                            if (isSelected) {
                              setSelectedDay(null);
                              setExpandedBillId(null);
                            } else {
                              setSelectedDay(day);
                              setExpandedBillId(null);
                            }
                          }}
                          className={`min-h-[54px] sm:min-h-[68px] py-1.5 px-0.5 min-w-0 overflow-hidden rounded-lg flex flex-col items-center justify-center text-xs transition-colors relative cursor-pointer ${
                            !cellBg ? "bg-muted/40 hover:bg-muted/70" : "hover:opacity-90"
                          } ${ringClass}`}
                          style={cellBg ? { backgroundColor: cellBg } : undefined}
                        >
                          {isSearchMatch && (
                            <span
                              className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400 shadow-sm"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className={`font-medium leading-none ${
                              isToday
                                ? "bg-primary text-primary-foreground w-6 h-6 rounded-full flex items-center justify-center"
                                : hasActivity
                                  ? "text-white"
                                  : "text-foreground"
                            }`}
                          >
                            {day.getDate()}
                          </span>
                          {mode === "analytics" && profit > 0 && (
                            <span className="text-[9px] sm:text-[10px] font-semibold text-white/95 mt-0.5 leading-tight text-center break-all sm:break-words tabular-nums max-w-full px-0.5">
                              {formatINR(profit)}
                            </span>
                          )}
                          {mode === "summary" && billCount > 0 && (
                            <span className="text-[9px] sm:text-[10px] font-semibold text-white/95 mt-0.5 leading-tight text-center">
                              {billCount} {billCount === 1 ? "bill" : "bills"}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Mode-Specific Legend */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2 border-t border-border/40">
                    {isSearching ? (
                      <div className="flex items-center gap-1.5 text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                        <span>Search match</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">
                        {format(currentMonth, "MMM yyyy")}:{" "}
                        {mode === "analytics"
                          ? `${formatINR(displayedMonthStats.profit)} profit`
                          : `${displayedMonthStats.bills} ${displayedMonthStats.bills === 1 ? "bill" : "bills"} (${formatINR(displayedMonthStats.revenue)})`}
                      </span>
                    )}

                    {mode === "analytics" ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-muted-foreground">
                          Low
                        </span>
                        {[0.1, 0.3, 0.55, 0.75, 1.0].map((ratio) => (
                          <div
                            key={ratio}
                            className="w-3.5 h-3.5 rounded"
                            style={{
                              backgroundColor: `hsl(142, 76%, ${85 - ratio * 55}%)`,
                            }}
                          />
                        ))}
                        <span className="text-[10px] text-muted-foreground">
                          High
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap">
                        {[
                          { label: "0", bg: "bg-muted/60 border border-border" },
                          { label: "1–2", color: "#15803d" },
                          { label: "3–5", color: "#166534" },
                          { label: "6–10", color: "#14532d" },
                          { label: "11+", color: "#052e16" },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="flex items-center gap-1 text-[10px] text-muted-foreground"
                          >
                            <span
                              className={`w-3 h-3 rounded inline-block ${item.bg ?? ""}`}
                              style={
                                item.color
                                  ? { backgroundColor: item.color }
                                  : undefined
                              }
                            />
                            <span>{item.label}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* ═══════ Selected Date Details (Mode-Aware) ═══════ */}
                {selectedDay ? (
                  <div className="bg-card rounded-xl border border-border p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-foreground">
                        {format(selectedDay, "EEEE, dd MMMM yyyy")}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDay(null);
                          setExpandedBillId(null);
                        }}
                        className="p-1.5 rounded-lg hover:bg-secondary transition-colors"
                        aria-label="Clear selected date"
                      >
                        <X className="w-4 h-4 text-muted-foreground" />
                      </button>
                    </div>

                    {!selectedDayData ? (
                      <p className="text-sm text-muted-foreground py-4 text-center">
                        No valid bills recorded on this date.
                      </p>
                    ) : mode === "analytics" ? (
                      <>
                        {/* Analytics Mode: Revenue, Net Profit, Margin */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-3">
                          <div className="text-center min-w-0">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              Revenue
                            </p>
                            <p className="text-sm sm:text-lg font-bold text-primary tabular-nums break-words">
                              {formatINR(selectedDayData.revenue)}
                            </p>
                          </div>
                          <div className="text-center min-w-0">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              Net Profit
                            </p>
                            <p className="text-sm sm:text-lg font-bold text-green-600 dark:text-green-500 tabular-nums break-words">
                              {formatINR(selectedDayData.profit)}
                            </p>
                          </div>
                          <div className="text-center min-w-0">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              Margin
                            </p>
                            <p className="text-sm sm:text-lg font-bold text-blue-500 tabular-nums">
                              {selectedDayData.revenue > 0
                                ? (
                                    (selectedDayData.profit /
                                      selectedDayData.revenue) *
                                    100
                                  ).toFixed(1)
                                : "0"}
                              %
                            </p>
                          </div>
                        </div>

                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wide mb-2">
                            Bills ({displayedDayOrders.length})
                          </p>
                          <div className="space-y-2">
                            {displayedDayOrders.map((order) => {
                              const orderProfit = calcOrderProfit(
                                order,
                                productMap,
                              );
                              const orderMargin =
                                order.total > 0
                                  ? ((orderProfit / order.total) * 100).toFixed(1)
                                  : "0";
                              const isExpanded = expandedBillId === order.id;
                              return (
                                <div
                                  key={order.id}
                                  className="bg-secondary/30 rounded-xl border border-border overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedBillId(
                                        isExpanded ? null : order.id,
                                      )
                                    }
                                    className="w-full flex items-center justify-between p-3 hover:bg-secondary/50 transition-colors gap-2"
                                  >
                                    <div className="text-left min-w-0">
                                      <p className="font-mono text-sm font-medium text-foreground truncate">
                                        {order.orderNumber}
                                      </p>
                                      <p className="text-xs text-muted-foreground truncate">
                                        {order.customerName || "Guest"}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <div className="text-right">
                                        <span className="font-bold text-green-600 dark:text-green-500 text-sm block tabular-nums">
                                          {formatINR(orderProfit)}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground">
                                          {orderMargin}% margin
                                        </span>
                                      </div>
                                      <ChevronDown
                                        className={`w-4 h-4 text-muted-foreground transition-transform ${
                                          isExpanded ? "rotate-180" : ""
                                        }`}
                                      />
                                    </div>
                                  </button>
                                  {isExpanded && (
                                    <div className="border-t border-border bg-background/50 px-3 py-2 space-y-1.5">
                                      {order.items.map((item, idx) => {
                                        const product = productMap.get(
                                          item.product.id,
                                        );
                                        const costPrice =
                                          product?.costPrice ?? 0;
                                        const lineProfit = calcItemProfit(
                                          item,
                                          costPrice,
                                        );

                                        if (item.isOutOfStock) {
                                          return (
                                            <div
                                              key={idx}
                                              className="flex justify-between text-xs text-muted-foreground py-0.5"
                                            >
                                              <span className="line-through">
                                                {item.product.name}
                                              </span>
                                              <span className="text-destructive font-medium">
                                                Stock Out
                                              </span>
                                            </div>
                                          );
                                        }
                                        return (
                                          <div
                                            key={idx}
                                            className="flex justify-between text-xs py-0.5 gap-2"
                                          >
                                            <div className="min-w-0">
                                              <span className="text-foreground font-medium">
                                                {item.product.name}
                                              </span>
                                              <span className="text-muted-foreground ml-1">
                                                ×{item.quantity}
                                              </span>
                                              {costPrice > 0 && (
                                                <span className="text-muted-foreground ml-1">
                                                  (CP: {formatINR(costPrice)})
                                                </span>
                                              )}
                                            </div>
                                            <span className="text-green-600 dark:text-green-500 font-medium shrink-0 tabular-nums">
                                              {formatINR(lineProfit)}
                                            </span>
                                          </div>
                                        );
                                      })}
                                      <div className="pt-1.5 border-t border-border/50 flex justify-end">
                                        <button
                                          type="button"
                                          onClick={() => setSelectedBill(order)}
                                          className="text-xs font-medium text-primary hover:underline"
                                        >
                                          View / Print Bill
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        {/* Summary Mode: Total Bills, Total Sales & Complete Bill Cards */}
                        <div className="grid grid-cols-2 gap-3 bg-muted/40 rounded-xl p-3">
                          <div className="text-center">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              Total Bills
                            </p>
                            <p className="text-lg font-bold text-foreground">
                              {displayedDayOrders.length}
                            </p>
                          </div>
                          <div className="text-center">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              Total Sales
                            </p>
                            <p className="text-lg font-bold text-primary tabular-nums">
                              {formatINRExact(
                                displayedDayOrders.reduce(
                                  (s, o) => s + o.total,
                                  0,
                                ),
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {displayedDayOrders.map((bill) => (
                            <button
                              type="button"
                              key={bill.id}
                              onClick={() => setSelectedBill(bill)}
                              className="w-full text-left bg-secondary/20 hover:bg-secondary/40 rounded-xl border border-border p-3.5 transition-colors space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-mono text-sm font-semibold text-foreground">
                                    {bill.orderNumber}
                                  </p>
                                  <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                                    <User className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      {bill.customerName || "Guest"}
                                    </span>
                                  </p>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="font-bold text-primary text-base tabular-nums">
                                    {formatINRExact(bill.total)}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground flex items-center gap-1 justify-end">
                                    <Clock className="w-3 h-3" />
                                    {format(new Date(bill.createdAt), "hh:mm a")}
                                  </p>
                                </div>
                              </div>

                              <div className="border-t border-border/50 pt-2 space-y-1">
                                {bill.items.map((item, idx) => {
                                  const unitPrice =
                                    item.overriddenPrice ?? item.product.price;
                                  const subtotal = unitPrice * item.quantity;
                                  return (
                                    <div
                                      key={idx}
                                      className="flex items-center justify-between gap-2 text-xs"
                                    >
                                      <span
                                        className={`truncate ${
                                          item.isOutOfStock
                                            ? "line-through text-muted-foreground"
                                            : "text-foreground"
                                        }`}
                                      >
                                        {item.product.name}{" "}
                                        {!item.isOutOfStock && (
                                          <span className="text-muted-foreground">
                                            ({item.quantity} × {formatINR(unitPrice)})
                                          </span>
                                        )}
                                      </span>
                                      <span className="font-medium shrink-0 tabular-nums">
                                        {item.isOutOfStock ? (
                                          <span className="text-destructive">
                                            Stock Out
                                          </span>
                                        ) : (
                                          formatINRExact(subtotal)
                                        )}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="text-center text-muted-foreground text-sm py-2">
                    {mode === "analytics"
                      ? "Tap any date to see its profit detail"
                      : "Tap any date to see its billing activity"}
                  </p>
                )}
              </div>
            )}

            {/* ═══════ Analytics Mode — Products Tab ═══════ */}
            {mode === "analytics" && activeTab === "products" && (
              <div className="space-y-4">
                <div className="bg-secondary/50 p-1 rounded-xl flex">
                  {(
                    [
                      ["today", "Today"],
                      ["week", "This Week"],
                      ["month", "This Month"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      type="button"
                      key={key}
                      onClick={() => setProductsFilter(key)}
                      className={`flex-1 py-2 min-h-[40px] rounded-lg text-sm font-medium transition-all ${
                        productsFilter === key
                          ? "bg-card shadow-sm text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="bg-card rounded-xl border border-border overflow-hidden">
                  <div className="p-4 pb-3 flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-amber-500" />
                    <h3 className="text-base font-semibold">
                      Top Sold Products
                    </h3>
                  </div>

                  {filteredProductSales.length > 0 ? (
                    <div className="divide-y divide-border/50">
                      {filteredProductSales.slice(0, 10).map((product, idx) => {
                        const rank = idx + 1;
                        return (
                          <div
                            key={product.name}
                            className="flex items-center gap-3 px-4 py-3"
                          >
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${getRankStyle(
                                rank,
                              )}`}
                            >
                              {rank}
                            </span>
                            <span className="flex-1 font-medium truncate">
                              {product.name}
                            </span>
                            <div className="text-right shrink-0">
                              <span className="font-semibold text-sm">
                                {product.quantity} sold
                              </span>
                              <span className="text-muted-foreground text-xs ml-2 tabular-nums">
                                {formatINR(product.revenue)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <Package className="w-8 h-8 mb-2" />
                      <p className="text-sm">No sales data for this period</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ─── Invoice Modal ────────────────────── */}
      <Dialog open={!!selectedBill} onOpenChange={() => setSelectedBill(null)}>
        <DialogContent className="max-w-md print:hidden" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="font-mono">
              {selectedBill?.orderNumber}
            </DialogTitle>
          </DialogHeader>

          {selectedBill && (
            <div className="space-y-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Customer</span>
                <span className="font-medium">
                  {selectedBill.customerName || "Guest"}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Date</span>
                <span>
                  {format(new Date(selectedBill.createdAt), "dd MMM yyyy")}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Time</span>
                <span>
                  {format(new Date(selectedBill.createdAt), "hh:mm a")}
                </span>
              </div>

              <div className="border-t border-border pt-4">
                <h4 className="font-medium mb-2">Items</h4>
                <div className="space-y-2 max-h-[40vh] overflow-y-auto pr-2">
                  {selectedBill.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex justify-between text-sm py-1 border-b border-border/30 last:border-0"
                    >
                      <div>
                        <span
                          className={`font-medium ${
                            item.isOutOfStock
                              ? "line-through decoration-destructive text-muted-foreground"
                              : ""
                          }`}
                        >
                          {item.product.name}
                        </span>
                        {!item.isOutOfStock && (
                          <div className="text-xs text-muted-foreground">
                            Qty: {item.quantity} ×{" "}
                            {formatINR(item.overriddenPrice ?? item.product.price)}
                          </div>
                        )}
                      </div>
                      <span className="font-medium tabular-nums">
                        {item.isOutOfStock ? (
                          <span className="text-destructive font-bold text-xs">
                            Stock Out
                          </span>
                        ) : (
                          formatINRExact(
                            (item.overriddenPrice ?? item.product.price) *
                              item.quantity,
                          )
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-border pt-4 flex justify-between font-bold text-lg">
                <span>Total</span>
                <span className="text-primary tabular-nums">
                  {formatINRExact(selectedBill.total)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => handlePrintBill(selectedBill)}
                className="w-full py-3 min-h-[44px] rounded-xl bg-secondary text-secondary-foreground font-medium hover:bg-secondary/80 transition-colors flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Cost PIN Dialog ──────────────────── */}
      <PinDialog
        open={showCostPinDialog}
        onOpenChange={setShowCostPinDialog}
        title="Cost Price Settings"
        description="Enter Cost Settings PIN to access cost prices"
        onSubmit={handleCostPinSubmit}
        onSuccess={onCostPinSuccess}
      />

      {/* ─── Cost Price Settings Sheet ──────────── */}
      <Sheet open={showSettings} onOpenChange={setShowSettings}>
        <SheetContent side="bottom" className="max-h-[85dvh] flex flex-col">
          <SheetHeader>
            <SheetTitle>Cost Price Settings</SheetTitle>
            <SheetDescription>
              Set the cost price for each product to calculate profit
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto mt-4 space-y-2 pr-1">
            {products.map((product) => (
              <div
                key={product.id}
                className="flex items-center gap-3 py-2 border-b border-border/50 last:border-0"
              >
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-foreground truncate">
                    {product.name}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm text-muted-foreground w-16 text-right tabular-nums">
                    {formatINR(product.price)}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={costPriceEdits[product.id] ?? ""}
                    onChange={(e) =>
                      setCostPriceEdits((prev) => ({
                        ...prev,
                        [product.id]: e.target.value,
                      }))
                    }
                    placeholder="Cost"
                    className="w-20 px-2 py-1.5 text-base sm:text-sm text-right rounded-lg bg-background border border-input focus:border-primary focus:ring-1 focus:ring-primary/20 outline-none transition-all"
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={saveCostPrices}
            disabled={isSavingCosts}
            className="w-full mt-4 py-3 min-h-[44px] rounded-xl bg-primary text-primary-foreground font-medium hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {isSavingCosts && <Loader2 className="w-4 h-4 animate-spin" />}
            {isSavingCosts ? "Saving..." : "Save"}
          </button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
