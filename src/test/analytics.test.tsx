import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Index from "@/pages/Index";
import AdminDashboard from "@/pages/AdminDashboard";
import Analytics from "@/pages/Analytics";
import App from "@/App";

const mockUpdateProduct = vi.fn().mockResolvedValue(undefined);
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
];

const mockOrders = [
  {
    id: "o1",
    orderNumber: "PH-261211001",
    customerName: "Alice",
    total: 200,
    createdAt: todayDate,
    status: "billed" as const,
    items: [
      { product: mockProducts[0], quantity: 2 },
    ],
  },
  {
    id: "o2",
    orderNumber: "PH-261211002",
    customerName: "Bob",
    total: 50,
    createdAt: todayDate,
    status: "billed" as const,
    items: [
      { product: mockProducts[1], quantity: 1 },
    ],
  },
  {
    id: "o3",
    orderNumber: "PH-261211003",
    customerName: "Charlie",
    total: 100,
    createdAt: todayDate,
    status: "pending" as const,
    items: [
      { product: mockProducts[0], quantity: 1 },
    ],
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
    updateOrder: vi.fn(),
    updateOrderStatus: vi.fn(),
    softDeleteOrder: vi.fn(),
    resetAllBills: vi.fn(),
    addProduct: vi.fn(),
    deleteProduct: vi.fn(),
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

describe("PH SUPPLIES Analytics & PIN Removal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("renders Analytics directly without a PIN, with Reports & Analytics FIRST and Billing History SECOND", () => {
    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    expect(screen.queryByText("Reports Access")).not.toBeInTheDocument();
    expect(screen.queryByText("History Access")).not.toBeInTheDocument();

    const reportsHeading = screen.getByText("Reports & Analytics");
    const historyHeading = screen.getByText("Billing History");

    expect(reportsHeading).toBeInTheDocument();
    expect(historyHeading).toBeInTheDocument();

    // Reports & Analytics appears BEFORE Billing History in DOM order
    expect(
      reportsHeading.compareDocumentPosition(historyHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Profit Calendar tab is default selected inside Reports & Analytics
    expect(screen.getByText("Today's Profit")).toBeInTheDocument();
    expect(screen.getAllByText("₹100").length).toBeGreaterThanOrEqual(1); // (100-60)*2 + (50-30)*1 = 80 + 20 = 100
    expect(screen.getByText("Profit Calendar")).toBeInTheDocument();
    expect(screen.getByText("Products")).toBeInTheDocument();
  });

  it("supports Profit Calendar day selection, bill profit breakdown, and month navigation", () => {
    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    const todayDayButton = screen
      .getAllByText("₹100")
      .find((el) => el.closest("button"))
      ?.closest("button");
    expect(todayDayButton).toBeTruthy();
    fireEvent.click(todayDayButton!);

    // Day detail panel shows Revenue, Net Profit, Margin, and Bills
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.getByText("₹250")).toBeInTheDocument();
    expect(screen.getByText("Net Profit")).toBeInTheDocument();
    expect(screen.getByText("40.0%")).toBeInTheDocument();
    expect(screen.getByText("Bills (2)")).toBeInTheDocument();

    // Expand first bill to verify CP & item profit
    fireEvent.click(screen.getByText("PH-261211001"));
    expect(screen.getByText("(CP: ₹60)")).toBeInTheDocument();
    expect(screen.getAllByText("₹80")).toHaveLength(2);
  });

  it("preserves Products analytics tab and Cost Price Settings management", async () => {
    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    // Switch to Products tab
    fireEvent.click(screen.getByText("Products"));
    expect(screen.getByText("Top Sold Products")).toBeInTheDocument();
    expect(screen.getByText("Widget A")).toBeInTheDocument();
    expect(screen.getByText("2 sold")).toBeInTheDocument();

    // Open Cost Price Settings -> verifies Cost Settings PIN -> opens Cost Price Settings sheet
    fireEvent.click(screen.getByTitle("Cost Price Settings"));
    expect(screen.getByText("Enter Cost Settings PIN to access cost prices")).toBeInTheDocument();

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

  it("preserves Billing History search, expandable daily records, invoice modal, and print", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <Analytics />
      </MemoryRouter>,
    );

    // Search for Alice
    const searchInput = screen.getByPlaceholderText(
      "Search by customer name or order number...",
    );
    fireEvent.change(searchInput, { target: { value: "Alice" } });

    expect(screen.getByText("1 bills")).toBeInTheDocument();
    expect(screen.getByText("₹200.00")).toBeInTheDocument();

    // Expand day
    fireEvent.click(screen.getByText("1 bills"));
    expect(screen.getByText("PH-261211001")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();

    // Open bill detail modal and print
    fireEvent.click(screen.getByText("PH-261211001"));
    expect(screen.getByRole("button", { name: /Print/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Print/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });
});
