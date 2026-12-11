import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Index from "@/pages/Index";
import AdminDashboard from "@/pages/AdminDashboard";
import Analytics from "@/pages/Analytics";
import PackCheck from "@/pages/PackCheck";
import { CartDrawer } from "@/components/CartDrawer";
import App from "@/App";

const mockUpdateProduct = vi.fn().mockResolvedValue(true);
const mockUpdateOrder = vi.fn().mockResolvedValue(true);
const mockUpdateOrderStatus = vi.fn().mockResolvedValue(undefined);
const mockVerifyPin = vi.fn().mockResolvedValue({ success: true });
const mockVerifyCostSettingsPin = vi.fn().mockResolvedValue({ success: true });
const mockChangePin = vi.fn().mockResolvedValue({ success: true });
const mockLogoutAdmin = vi.fn();

const todayDate = new Date();

const mockProducts = [
  {
    id: "p1",
    name: "Widget A",
    price: 100,
    costPrice: 60,
    category: "Hardware",
  },
  {
    id: "p2",
    name: "Widget B",
    price: 50,
    costPrice: 30,
    category: "Hardware",
  },
  {
    id: "p3",
    name: "Industrial Pump",
    price: 15000,
    costPrice: 10000,
    category: "Machinery",
  },
];

const mockOrders = [
  {
    id: "o1",
    orderNumber: "PH-261211001",
    customerName: "Alice",
    total: 200,
    createdAt: todayDate,
    status: "billed" as const,
    items: [{ product: mockProducts[0], quantity: 2 }],
  },
  {
    id: "o2",
    orderNumber: "PH-261211002",
    customerName: "Bob",
    total: 50,
    createdAt: todayDate,
    status: "billed" as const,
    items: [{ product: mockProducts[1], quantity: 1 }],
  },
  {
    id: "o3",
    orderNumber: "PH-261211003",
    customerName: "Charlie",
    total: 100,
    createdAt: todayDate,
    status: "pending" as const,
    items: [{ product: mockProducts[0], quantity: 1 }],
  },
];

vi.mock("@/context/BillingContext", () => ({
  BillingProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useBilling: () => ({
    products: mockProducts,
    orders: mockOrders,
    cart: [],
    loading: false,
    updateProduct: mockUpdateProduct,
    getCartItemCount: () => 0,
    getCartTotal: () => 0,
    addToCart: vi.fn(),
    removeFromCart: vi.fn(),
    updateQuantity: vi.fn(),
    updatePrice: vi.fn(),
    clearCart: vi.fn(),
    createOrder: vi.fn(),
    updateOrder: mockUpdateOrder,
    updateOrderStatus: mockUpdateOrderStatus,
    softDeleteOrder: vi.fn(),
    resetAllBills: vi.fn(),
    addProduct: vi.fn().mockResolvedValue(true),
    deleteProduct: vi.fn().mockResolvedValue(true),
  }),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    isOwnerAuthenticated: false,
    isAdminAuthenticated: true,
    loading: false,
    verifyPin: mockVerifyPin,
    verifyCostSettingsPin: mockVerifyCostSettingsPin,
    changePin: mockChangePin,
    logoutOwner: vi.fn(),
    logoutAdmin: mockLogoutAdmin,
    getOwnerSessionToken: () => null,
    checkAuth: vi.fn(),
    checkAdminStatus: vi.fn(),
    setupAdmin: vi.fn(),
  }),
}));

describe("PH SUPPLIES Dashboard, Analytics, Pack & Check, and Cart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  it("opens main app directly without an Access PIN gate", () => {
    render(<App />);
    expect(screen.getByText("PH SUPPLIES")).toBeInTheDocument();
    expect(screen.queryByText("Enter PIN to access")).not.toBeInTheDocument();
  });

  it("replaces History and Reports cards with Analytics on the dashboard", () => {
    render(
      <MemoryRouter>
        <Index />
      </MemoryRouter>,
    );

    expect(screen.getByText("Taking Order")).toBeInTheDocument();
    expect(screen.getByText("Pack & Check")).toBeInTheDocument();
    expect(screen.getByText("Billing")).toBeInTheDocument();
    expect(screen.getByText("Analytics")).toBeInTheDocument();
    expect(screen.getByText("Reset All")).toBeInTheDocument();

    expect(screen.queryByText("History")).not.toBeInTheDocument();
    expect(screen.queryByText("Reports")).not.toBeInTheDocument();
    expect(screen.queryByText("Lock App")).not.toBeInTheDocument();
  });

  it("removes Main App, History, and Reports PIN options from Admin Dashboard while keeping Cost Price Settings PIN and Admin Code", () => {
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(screen.queryByText("Main App PIN")).not.toBeInTheDocument();
    expect(screen.queryByText("Reports Page PIN")).not.toBeInTheDocument();
    expect(screen.queryByText("History Page PIN")).not.toBeInTheDocument();

    expect(screen.getByText("Cost Price Settings PIN")).toBeInTheDocument();
    expect(screen.getByText("Admin Code")).toBeInTheDocument();
  });

  it("supports Two-Mode System with one shared calendar, persists mode in localStorage, and preserves selected date across switches", () => {
    const { unmount } = render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    // Default is Analytics Mode
    expect(screen.getByRole("tab", { name: "Analytics Mode" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Today's Profit")).toBeInTheDocument();
    expect(screen.getAllByText("₹100").length).toBeGreaterThanOrEqual(1);

    // Click Today button to select today's date
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByText("Bills (2)")).toBeInTheDocument();

    // Switch to Summary Mode -> calendar & selected date stay active, view switches to billing records
    fireEvent.click(screen.getByRole("tab", { name: "Summary Mode" }));
    expect(localStorage.getItem("ph_supplies_analytics_mode")).toBe("summary");
    expect(screen.getByText("Today's Bills")).toBeInTheDocument();
    expect(screen.getByText("Total Bills")).toBeInTheDocument();
    expect(screen.getByText("Total Sales")).toBeInTheDocument();
    expect(screen.getByText("₹250.00")).toBeInTheDocument();
    expect(screen.getByText("PH-261211001")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();

    // Summary Mode calendar uses dark green (#15803d) for 1-2 bills
    const summaryDayBtn = screen
      .getAllByText("2 bills")
      .map((el) => el.closest("button"))
      .find((btn) => btn && btn.style.backgroundColor);
    expect(summaryDayBtn).toHaveStyle({ backgroundColor: "#15803d" });

    // Re-mounting restores Summary Mode from localStorage
    unmount();
    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tab", { name: "Summary Mode" })).toHaveAttribute("aria-selected", "true");
  });

  it("supports clickable summary cards, Today/Clear buttons, and shared search with calendar highlighting & bill printing", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    // Click Best Day card in Analytics Mode
    fireEvent.click(screen.getByText("Best Day").closest("button")!);
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.getByText("Net Profit")).toBeInTheDocument();
    expect(screen.getByText("40.0%")).toBeInTheDocument();

    // Clear selection
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("Bills (2)")).not.toBeInTheDocument();

    // Switch to Summary Mode and search for Alice
    fireEvent.click(screen.getByRole("tab", { name: "Summary Mode" }));
    const searchInput = screen.getByPlaceholderText("Search customer, bill #, item...");
    fireEvent.change(searchInput, { target: { value: "Alice" } });

    expect(screen.getByText(/1 bill across 1 day/i)).toBeInTheDocument();
    expect(screen.getByText("PH-261211001")).toBeInTheDocument();
    expect(screen.queryByText("PH-261211002")).not.toBeInTheDocument();

    // Click bill to open modal and print
    fireEvent.click(screen.getByText("PH-261211001"));
    fireEvent.click(screen.getByRole("button", { name: /Print/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });

  it("preserves Products analytics tab and Cost Price Settings management", async () => {
    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("Products"));
    expect(screen.getByText("Top Sold Products")).toBeInTheDocument();
    expect(screen.getByText("Widget A")).toBeInTheDocument();
    expect(screen.getByText("2 sold")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Cost Price Settings"));
    const pinInput = screen.getByPlaceholderText("Enter PIN");
    fireEvent.change(pinInput, { target: { value: "0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() => {
      expect(mockVerifyCostSettingsPin).toHaveBeenCalledWith("0000");
    });

    await waitFor(() => {
      expect(
        screen.getByText("Set the cost price for each product to calculate profit"),
      ).toBeInTheDocument();
    });

    const costInputs = screen.getAllByPlaceholderText("Cost");
    fireEvent.change(costInputs[0], { target: { value: "65" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mockUpdateProduct).toHaveBeenCalledWith("p1", {
        name: "Widget A",
        price: 100,
        costPrice: 65,
        category: "Hardware",
      });
    });
  });

  it("removes Delete Order from Pack & Check and shows only search bar initially when adding products", () => {
    render(
      <MemoryRouter>
        <PackCheck />
      </MemoryRouter>,
    );

    expect(screen.queryByText("Delete Order")).not.toBeInTheDocument();

    // Open Edit dialog for pending order
    fireEvent.click(screen.getByRole("button", { name: /Edit/i }));
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));

    // Initially, search bar is shown and Widget B is NOT pre-populated
    const productSearch = screen.getByPlaceholderText("Search product by name...");
    expect(productSearch).toBeInTheDocument();
    expect(screen.queryByText("Widget B")).not.toBeInTheDocument();

    // Typing "Widget B" reveals matching product and allows selecting it
    fireEvent.change(productSearch, { target: { value: "Widget B" } });
    expect(screen.getByText("Widget B")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Widget B").closest("button")!);
    expect(screen.getByText("Widget B")).toBeInTheDocument();
  });

  it("allows typing customer name in CartDrawer without unmounting or losing input", () => {
    const onCustomerNameChange = vi.fn();
    const onCreateOrder = vi.fn().mockResolvedValue(true);

    render(
      <CartDrawer
        isOpen={true}
        onOpenChange={vi.fn()}
        cart={[{ product: mockProducts[0], quantity: 2 }]}
        onUpdateQuantity={vi.fn()}
        onRemove={vi.fn()}
        total={200}
        onCreateOrder={onCreateOrder}
        customerName=""
        onCustomerNameChange={onCustomerNameChange}
      />,
    );

    const input = screen.getByPlaceholderText("Customer Name");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Ramesh" } });

    expect(onCustomerNameChange).toHaveBeenCalledWith("Ramesh");
    expect(screen.getByText("Current Order")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Order" })).toBeInTheDocument();
  });

  it("displays exact Indian Rupee amounts without k or L abbreviations across Analytics cards and calendar", () => {
    // Temporarily add a high-value billed order to mockOrders to verify ₹1,25,000 formatting
    mockOrders.push({
      id: "o-large",
      orderNumber: "PH-261211099",
      customerName: "Mega Corp",
      total: 375000,
      createdAt: todayDate,
      status: "billed" as const,
      items: [{ product: mockProducts[2], quantity: 25 }], // profit: (15000 - 10000) * 25 = 125000; total today = 125100
    });

    try {
      render(
        <MemoryRouter>
          <Analytics />
        </MemoryRouter>,
      );

      // Exact Indian comma formatting, no "k" or "L" abbreviations
      expect(screen.getAllByText("₹1,25,100").length).toBeGreaterThanOrEqual(4);
      expect(screen.queryByText(/125\.1k/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/1\.25L/i)).not.toBeInTheDocument();
    } finally {
      mockOrders.pop();
    }
  });
});
