import {
    Drawer,
    DrawerContent,
    DrawerHeader,
    DrawerTitle,
    DrawerDescription,
    DrawerClose,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Loader2, Minus, Plus, X } from "lucide-react";
import { CartItem } from "@/context/BillingContext";

interface CartDrawerProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    cart: CartItem[];
    onUpdateQuantity: (productId: string, quantity: number) => void;
    onRemove: (productId: string) => void;
    total: number;
    /** Returns true when the order was created and the drawer may close. */
    onCreateOrder: () => Promise<boolean> | boolean;
    customerName: string;
    onCustomerNameChange: (name: string) => void;
    isSubmitting?: boolean;
}

/**
 * Cart drawer used on the Taking Order page.
 *
 * Root cause of the old "page jumps / blank screen when typing the customer
 * name" bug: vaul's default `repositionInputs` behaviour rewrites the drawer's
 * inline `height`/`bottom` on every visualViewport resize (i.e. whenever the
 * mobile keyboard opens) and its body-style handling sets `position: fixed`
 * with a negative `top` on <body> and scrolls the window to 0. Together with
 * the fixed `85vh` height this pushed the drawer content off-screen, so the
 * page appeared to jump to the top or go blank until the drawer was reopened.
 *
 * We now disable that repositioning (`repositionInputs={false}`), keep vaul
 * away from <body> styles (`noBodyStyles`), only allow dragging from the
 * handle (so scrolling/tapping inside the cart can't drag the drawer) and size
 * the drawer with dynamic viewport units so the native browser keyboard
 * handling keeps the customer name input and buttons visible.
 */
export function CartDrawer({
    isOpen,
    onOpenChange,
    cart,
    onUpdateQuantity,
    total,
    onCreateOrder,
    customerName,
    onCustomerNameChange,
    isSubmitting = false,
}: CartDrawerProps) {
    const handleConfirm = async () => {
        if (isSubmitting) return;
        const ok = await onCreateOrder();
        if (ok) onOpenChange(false);
    };

    return (
        <Drawer
            open={isOpen}
            onOpenChange={onOpenChange}
            shouldScaleBackground={false}
            repositionInputs={false}
            noBodyStyles
            handleOnly
        >
            <DrawerContent className="h-[85dvh] max-h-[85dvh] flex flex-col">
                <DrawerHeader className="border-b border-border/50 pb-4 shrink-0">
                    <div className="flex items-center justify-between">
                        <DrawerTitle className="text-2xl font-bold">Current Order</DrawerTitle>
                        <DrawerClose asChild>
                            <Button variant="ghost" size="icon" className="rounded-full h-10 w-10" aria-label="Close cart">
                                <X className="w-5 h-5" />
                            </Button>
                        </DrawerClose>
                    </div>
                    <DrawerDescription className="sr-only">
                        Review cart items, enter the customer name and confirm the order.
                    </DrawerDescription>
                </DrawerHeader>

                <div className="px-4 pt-4 flex-1 overflow-hidden flex flex-col min-h-0">
                    {/* Bill View Header */}
                    <div className="grid grid-cols-12 gap-2 text-sm font-medium text-muted-foreground mb-2 px-2 shrink-0">
                        <div className="col-span-5">Item</div>
                        <div className="col-span-3 text-center">Qty</div>
                        <div className="col-span-2 text-right">Price</div>
                        <div className="col-span-2 text-right">Total</div>
                    </div>

                    <div className="flex-1 overflow-y-auto overscroll-contain -mx-4 px-4">
                        <div className="space-y-1 pb-4">
                            {cart.length === 0 ? (
                                <div className="text-center py-12 text-muted-foreground">
                                    <p>Cart is empty</p>
                                </div>
                            ) : (
                                cart.map((item) => (
                                    <div key={item.product.id} className={`grid grid-cols-12 gap-2 items-center text-sm py-2 border-b border-border/50 last:border-none ${item.quantity === 0 ? "grayscale opacity-60" : ""}`}>
                                        {/* Product Name */}
                                        <div className="col-span-5 font-medium truncate pr-1">
                                            {item.product.name}
                                        </div>

                                        {/* Quantity Controls */}
                                        <div className="col-span-3 flex items-center justify-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => onUpdateQuantity(item.product.id, item.quantity - 1)}
                                                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors disabled:opacity-50"
                                                disabled={item.quantity <= 0}
                                                aria-label="Decrease quantity"
                                            >
                                                <Minus className="w-3.5 h-3.5" />
                                            </button>
                                            <span className={`min-w-[1.5rem] text-center font-medium ${item.quantity === 0 ? "text-destructive" : ""}`}>{item.quantity}</span>
                                            <button
                                                type="button"
                                                onClick={() => onUpdateQuantity(item.product.id, item.quantity + 1)}
                                                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                                                aria-label="Increase quantity"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                            </button>
                                        </div>

                                        {/* Unit Price */}
                                        <div className="col-span-2 text-right text-muted-foreground">
                                            ₹{item.overriddenPrice ?? item.product.price}
                                        </div>

                                        {/* Line Total */}
                                        <div className="col-span-2 text-right font-medium">
                                            ₹{(item.overriddenPrice ?? item.product.price) * item.quantity}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                <form
                    className="p-4 border-t border-border bg-muted/20 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]"
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleConfirm();
                    }}
                >
                    <div className="mb-4">
                        <label htmlFor="cart-customer-name" className="sr-only">Customer Name</label>
                        <input
                            id="cart-customer-name"
                            type="text"
                            placeholder="Customer Name"
                            value={customerName}
                            onChange={(e) => onCustomerNameChange(e.target.value)}
                            autoComplete="off"
                            enterKeyHint="done"
                            className="w-full px-4 py-3 text-base rounded-xl border border-input bg-background focus:ring-2 focus:ring-primary/20 outline-none"
                        />
                    </div>

                    <div className="flex justify-between items-center mb-4 text-xl font-bold">
                        <span>Grand Total</span>
                        <span className="text-primary">₹{total}</span>
                    </div>

                    <div className="flex gap-3">
                        <DrawerClose asChild>
                            <Button type="button" variant="outline" className="flex-1 h-12 text-base rounded-xl">
                                Continue Ordering
                            </Button>
                        </DrawerClose>
                        <Button
                            type="submit"
                            className="flex-1 h-12 text-base rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                            disabled={cart.length === 0 || isSubmitting}
                        >
                            {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : "Confirm Order"}
                        </Button>
                    </div>
                </form>
            </DrawerContent>
        </Drawer>
    );
}
