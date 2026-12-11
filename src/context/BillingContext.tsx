import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { useOfflineSync } from "@/hooks/useOfflineSync";

export interface Product {
  id: string;
  name: string;
  price: number;
  costPrice: number;
  category: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  overriddenPrice?: number;
  isOutOfStock?: boolean;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  items: CartItem[];
  total: number;
  createdAt: Date;
  status: "pending" | "packed" | "billed" | "deleted";
}

interface BillingContextType {
  products: Product[];
  cart: CartItem[];
  orders: Order[];
  loading: boolean;
  addToCart: (product: Product, quantity?: number) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  updatePrice: (productId: string, price: number) => void;
  clearCart: () => void;
  createOrder: (customerName: string) => Promise<Order | null>;
  updateOrder: (
    orderId: string,
    items: CartItem[],
    total: number,
  ) => Promise<boolean>;
  updateOrderStatus: (
    orderId: string,
    status: Order["status"],
  ) => Promise<void>;
  softDeleteOrder: (orderId: string) => Promise<void>;
  resetAllBills: () => Promise<void>;
  getCartTotal: () => number;
  getCartItemCount: () => number;
  addProduct: (product: Omit<Product, "id">) => Promise<boolean>;
  updateProduct: (id: string, product: Omit<Product, "id">) => Promise<boolean>;
  deleteProduct: (id: string) => Promise<boolean>;
}

const BillingContext = createContext<BillingContextType | undefined>(undefined);

export function BillingProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>(() => {
    const saved = localStorage.getItem("ph_cart");
    return saved ? JSON.parse(saved) : [];
  });
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  // Tracks whether the initial cache/DB load has happened so that we don't
  // overwrite the localStorage cache with an empty array on first render.
  const ordersHydrated = useRef(false);
  // Monotonic counters used to drop stale responses when several realtime
  // events trigger overlapping refetches (prevents older data overwriting newer).
  const ordersFetchSeq = useRef(0);
  const productsFetchSeq = useRef(0);
  // Guards the offline queue processor so the same operation is never sent twice
  const processingOpRef = useRef<string | null>(null);

  // Persist cart to local storage whenever it changes
  useEffect(() => {
    localStorage.setItem("ph_cart", JSON.stringify(cart));
  }, [cart]);

  // Persist orders cache whenever orders change (replaces scattered manual writes
  // that used stale closure copies of `orders`).
  useEffect(() => {
    if (!ordersHydrated.current) return;
    localStorage.setItem("ph_orders", JSON.stringify(orders));
  }, [orders]);

  const {
    isOnline,
    addPendingOperation,
    pendingOperations,
    removePendingOperation,
  } = useOfflineSync();

  // Sync Processor
  useEffect(() => {
    const processQueue = async () => {
      if (!isOnline || pendingOperations.length === 0) return;

      const op = pendingOperations[0]; // Process one at a time (FIFO)
      // Another run is already sending this op – don't send it twice.
      if (processingOpRef.current === op.id) return;
      processingOpRef.current = op.id;
      let success = false;

      try {
        console.log("Processing pending op:", op.type);
        if (op.type === "create_order") {
          const { order, items } = op.data;
          // Upsert order
          const { error: orderError } = await supabase
            .from("orders")
            .upsert(order);
          if (!orderError) {
            // Replace items for this order so a retried op can never duplicate them
            await supabase.from("order_items").delete().eq("order_id", order.id);
            const { error: itemsError } = await supabase
              .from("order_items")
              .insert(items);
            if (!itemsError) success = true;
          }
        } else if (op.type === "update_order") {
          const { orderId, total, items } = op.data;

          const { error } = await supabase.rpc("update_order_items", {
            p_order_id: orderId,
            p_total: total,
            p_items: items,
          });

          if (!error) success = true;
        } else if (op.type === "update_status") {
          const { orderId, status } = op.data;
          const { error } = await supabase
            .from("orders")
            .update({ status })
            .eq("id", orderId);
          if (!error) success = true;
        }
      } catch (e) {
        console.error("Sync failed for op:", op.id, e);
      } finally {
        processingOpRef.current = null;
      }

      if (success) {
        removePendingOperation(op.id);
      }
    };

    if (isOnline && pendingOperations.length > 0) {
      processQueue();
    }
  }, [isOnline, pendingOperations, removePendingOperation]);

  // Fetch products from database
  const fetchProducts = useCallback(async () => {
    const seq = ++productsFetchSeq.current;
    // 1. Load from cache first
    const cachedProducts = localStorage.getItem("ph_products");
    if (cachedProducts && seq === 1) {
      try {
        setProducts(JSON.parse(cachedProducts));
      } catch {
        /* ignore corrupt cache */
      }
    }

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("name");

    if (error) {
      console.error("Error fetching products:", error);
      return;
    }
    if (seq !== productsFetchSeq.current) return; // a newer fetch is in flight

    const mappedProducts = data.map((p: Record<string, unknown>) => ({
      id: p.id as string,
      name: p.name as string,
      price: Number(p.price),
      costPrice: Number(p.cost_price ?? 0),
      category: p.category as string,
    }));

    setProducts(mappedProducts);
    localStorage.setItem("ph_products", JSON.stringify(mappedProducts));
  }, []);

  // Fetch orders from database (paginated so >1000 rows from earlier months never truncate new orders/items)
  const fetchOrders = useCallback(async () => {
    const seq = ++ordersFetchSeq.current;
    // 1. Load from cache (first load only)
    if (seq === 1) {
      const cachedOrders = localStorage.getItem("ph_orders");
      if (cachedOrders) {
        try {
          const parsed = JSON.parse(cachedOrders) as Order[];
          setOrders(
            parsed.map((o) => ({
              ...o,
              createdAt: new Date(o.createdAt),
            })),
          );
        } catch {
          /* ignore corrupt cache */
        }
      }
    }

    const PAGE_SIZE = 1000;

    // Fetch all non-deleted orders in pages
    const ordersData: Array<{
      id: string;
      order_number: string;
      customer_name: string;
      total: number;
      status: string;
      created_at: string;
    }> = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .neq("status", "deleted")
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        console.error("Error fetching orders:", error);
        ordersHydrated.current = true;
        return;
      }
      if (!data || data.length === 0) break;
      ordersData.push(...data);
      if (data.length < PAGE_SIZE) break;
    }

    // Fetch all order_items in pages (newest first)
    const itemsData: Array<{
      id: string;
      order_id: string;
      product_id: string;
      product_name: string;
      product_price: number;
      quantity: number;
      is_out_of_stock: boolean;
    }> = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("order_items")
        .select("*")
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        console.error("Error fetching order items:", error);
        ordersHydrated.current = true;
        return;
      }
      if (!data || data.length === 0) break;
      itemsData.push(...data);
      if (data.length < PAGE_SIZE) break;
    }
    if (seq !== ordersFetchSeq.current) return; // stale response – drop it

    const ordersWithItems: Order[] = ordersData.map((order) => ({
      id: order.id,
      orderNumber: order.order_number,
      customerName: order.customer_name,
      total: Number(order.total),
      status: order.status as Order["status"],
      createdAt: new Date(order.created_at),
      items: itemsData
        .filter((item) => item.order_id === order.id)
        .map((item) => ({
          product: {
            id: item.product_id,
            name: item.product_name,
            price: Number(item.product_price),
            costPrice: 0,
            category: "",
          },
          quantity: item.quantity,
          isOutOfStock: item.is_out_of_stock,
        })),
    }));

    setOrders(ordersWithItems);
    ordersHydrated.current = true;
  }, []);

  // Initial fetch
  useEffect(() => {
    const initData = async () => {
      setLoading(true);
      await Promise.all([fetchProducts(), fetchOrders()]);
      setLoading(false);
    };
    initData();
  }, [fetchProducts, fetchOrders]);

  // Real-time subscriptions
  useEffect(() => {
    const ordersChannel = supabase
      .channel("orders-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        () => {
          fetchOrders();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "order_items" },
        () => {
          fetchOrders();
        },
      )
      .subscribe();

    const productsChannel = supabase
      .channel("products-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          fetchProducts();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ordersChannel);
      supabase.removeChannel(productsChannel);
    };
  }, [fetchOrders, fetchProducts]);

  const addToCart = (product: Product, quantity = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + quantity }
            : item,
        );
      }
      return [...prev, { product, quantity }];
    });
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity < 0) {
      quantity = 0;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item,
      ),
    );
  };

  const updatePrice = (productId: string, price: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId
          ? { ...item, overriddenPrice: price }
          : item,
      ),
    );
  };

  const clearCart = () => {
    setCart([]);
  };

  const generateBillNumber = async (now: Date = new Date()): Promise<string> => {
    const yy = format(now, "yy");
    const MM = format(now, "MM");
    const dd = format(now, "dd");
    const datePrefix = `PH-${yy}${MM}${dd}`;

    // 1. Check local state (captures offline/pending orders for today)
    const localDailyOrders = orders
      .filter((o) => o.orderNumber.startsWith(datePrefix))
      .map((o) => o.orderNumber);

    let maxCounter = 0;
    localDailyOrders.forEach((num) => {
      const suffix = num.slice(datePrefix.length);
      const c = parseInt(suffix, 10);
      if (!isNaN(c) && c > maxCounter) maxCounter = c;
    });

    // 2. Always check DB when online (includes deleted orders & other devices)
    if (isOnline) {
      const { data } = await supabase
        .from("orders")
        .select("order_number")
        .ilike("order_number", `${datePrefix}%`)
        .order("order_number", { ascending: false })
        .limit(1);

      if (data && data.length > 0) {
        const lastNum = data[0].order_number;
        const suffix = lastNum.slice(datePrefix.length);
        const c = parseInt(suffix, 10);
        if (!isNaN(c) && c > maxCounter) {
          maxCounter = c;
        }
      }
    }

    return `${datePrefix}${String(maxCounter + 1).padStart(3, "0")}`;
  };

  const createOrder = async (customerName: string): Promise<Order | null> => {
    if (cart.length === 0) return null;
    if (!customerName || customerName.trim() === "") {
      console.error("Customer name is mandatory");
      return null;
    }

    const now = new Date();
    const total = getCartTotal();
    let orderNumber = await generateBillNumber(now);

    // OPTIMISTIC UPDATE
    const newId = crypto.randomUUID();
    const newOrderData = {
      id: newId,
      order_number: orderNumber,
      customer_name: customerName.trim(),
      total,
      status: "pending",
      created_at: now.toISOString(),
    };

    const newOrder: Order = {
      id: newId,
      orderNumber: orderNumber,
      customerName: customerName.trim(),
      items: [...cart],
      total,
      createdAt: now,
      status: "pending",
    };

    // Update Local immediately (functional update avoids stale `orders` closures)
    ordersHydrated.current = true;
    setOrders((prev) => [newOrder, ...prev]);
    clearCart();

    const dbItems = cart.map((item) => ({
      order_id: newId,
      product_id: item.product.id,
      product_name: item.product.name,
      product_price: item.overriddenPrice ?? item.product.price,
      quantity: item.quantity,
    }));

    // If Offline, queue it
    if (!isOnline) {
      addPendingOperation("create_order", {
        order: newOrderData,
        items: dbItems,
      });
      return newOrder;
    }

    try {
      let { error: orderError } = await supabase
        .from("orders")
        .insert(newOrderData);

      // If another device just claimed this order_number, regenerate and retry once
      if (orderError && orderError.code === "23505") {
        orderNumber = await generateBillNumber(now);
        newOrderData.order_number = orderNumber;
        newOrder.orderNumber = orderNumber;
        setOrders((prev) =>
          prev.map((o) => (o.id === newId ? { ...o, orderNumber } : o)),
        );
        const retry = await supabase.from("orders").insert(newOrderData);
        orderError = retry.error;
      }

      if (orderError) throw orderError;
      const { error: itemsError } = await supabase
        .from("order_items")
        .insert(dbItems);
      if (itemsError) throw itemsError;
    } catch (e) {
      console.error("Online creation failed, queuing offline:", e);
      addPendingOperation("create_order", {
        order: newOrderData,
        items: dbItems,
      });
    }

    return newOrder;
  };

  const addProduct = async (product: Omit<Product, "id">): Promise<boolean> => {
    const { error } = await supabase.from("products").insert({
      name: product.name,
      price: product.price,
      cost_price: product.costPrice ?? 0,
      category: product.category,
    });

    if (error) {
      console.error("Error adding product:", error);
      return false;
    }
    fetchProducts();
    return true;
  };

  const updateProduct = async (
    id: string,
    product: Omit<Product, "id">,
  ): Promise<boolean> => {
    const { error } = await supabase
      .from("products")
      .update({
        name: product.name,
        price: product.price,
        cost_price: product.costPrice ?? 0,
        category: product.category,
      })
      .eq("id", id);

    if (error) {
      console.error("Error updating product:", error);
      return false;
    }
    // Reflect the change immediately even if the realtime event is delayed
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...product, id } : p)),
    );
    return true;
  };

  const deleteProduct = async (id: string): Promise<boolean> => {
    const { error } = await supabase.from("products").delete().eq("id", id);

    if (error) {
      console.error("Error deleting product:", error);
      return false;
    }
    setProducts((prev) => prev.filter((p) => p.id !== id));
    return true;
  };

  // 5. Refactor `updateOrder` to use optimistic updates and fallback to offline queue on failure.
  const updateOrder = async (
    orderId: string,
    items: CartItem[],
    total: number,
  ): Promise<boolean> => {
    // OPTIMISTIC UPDATE (functional update avoids stale `orders` closures)
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, items, total } : o)),
    );

    const dbItems = items.map((item) => ({
      order_id: orderId,
      product_id: item.product.id,
      product_name: item.product.name,
      product_price: item.overriddenPrice ?? item.product.price,
      quantity: item.quantity,
      is_out_of_stock: item.isOutOfStock ?? false,
    }));

    if (!isOnline) {
      addPendingOperation("update_order", { orderId, total, items: dbItems });
      return true;
    }

    try {
      const { error } = await supabase.rpc("update_order_items", {
        p_order_id: orderId,
        p_total: total,
        p_items: dbItems,
      });

      if (error) throw error;
    } catch (e) {
      console.error("Online update failed, queuing offline:", e);
      addPendingOperation("update_order", { orderId, total, items: dbItems });
    }

    return true;
  };

  // 5. Refactor `updateOrderStatus` to use optimistic updates and fallback to offline queue on failure.
  const updateOrderStatus = async (
    orderId: string,
    status: Order["status"],
  ) => {
    // Optimistic Update (functional update avoids stale `orders` closures, so
    // two quick status changes can no longer undo each other)
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status } : o)),
    );

    if (!isOnline) {
      addPendingOperation("update_status", { orderId, status });
      return;
    }

    const { error } = await supabase
      .from("orders")
      .update({ status })
      .eq("id", orderId);

    if (error) {
      console.error("Error updating order status:", error);
      // Revert optimism? Or Queue it? Queueing is safer.
      addPendingOperation("update_status", { orderId, status });
    }
  };

  const softDeleteOrder = async (orderId: string) => {
    await updateOrderStatus(orderId, "deleted");
  };

  const resetAllBills = async () => {
    const { error } = await supabase
      .from("orders")
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000"); // Delete all

    if (error) {
      console.error("Error resetting bills:", error);
    }
    setCart([]);
    await fetchOrders();
  };

  const getCartTotal = () => {
    return cart.reduce((sum, item) => {
      if (item.isOutOfStock) return sum;
      const price = item.overriddenPrice ?? item.product.price;
      return sum + price * item.quantity;
    }, 0);
  };

  const getCartItemCount = () => {
    return cart.reduce((sum, item) => sum + item.quantity, 0);
  };

  return (
    <BillingContext.Provider
      value={{
        products,
        cart,
        orders,
        loading,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        createOrder,
        updateOrder,
        updateOrderStatus,
        softDeleteOrder,
        resetAllBills,
        getCartTotal,
        getCartItemCount,
        addProduct,
        updateProduct,
        updatePrice,
        deleteProduct,
      }}
    >
      {children}
    </BillingContext.Provider>
  );
}

export function useBilling() {
  const context = useContext(BillingContext);
  if (context === undefined) {
    throw new Error("useBilling must be used within a BillingProvider");
  }
  return context;
}
