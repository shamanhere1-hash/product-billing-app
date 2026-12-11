import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { format } from "date-fns";
import { matchesFuzzySubsequence } from "@/lib/utils";
import { ProductSelector } from "@/components/ProductSelector";
import { CartItemComponent } from "@/components/CartItem";
import TakingOrder from "@/pages/TakingOrder";
import Billing from "@/pages/Billing";
import ProductManagement from "@/pages/ProductManagement";

const mockUpdateOrderStatus = vi.fn().mockResolvedValue(undefined);
const mockUpdateOrder = vi.fn().mockResolvedValue(true);
const mockAddProduct = vi.fn().mockResolvedValue(true);
const mockUpdateProduct = vi.fn().mockResolvedValue(true);

const mockProducts = [
  {
    id: "p1",
    name: "Chocolates",
    price: 45,
    costPrice: 30,
    category: "Snacks",
  },
  {
    id: "p2",
    name: "Cold Coffee",
    price: 60,
    costPrice: 40,
    category: "Drinks",
  },
  {
    id: "p3",
    name: "Chili Chips",
    price: 20,
    costPrice: 12,
    category: "Snacks",
  },
];

const today = new Date();
const mockPackedOrder = {
  id: "ord-1",
  orderNumber: `PH-${format(today, "yyMMdd")}001`,
  customerName: "Asha",
  total: 90,
  createdAt: today,
  status: "packed" as const,
  items: [{ product: mockProducts[0], quantity: 2 }],
};

vi.mock("@/context/BillingContext", () => ({
  BillingProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useBilling: () => ({
    products: mockProducts,
    orders: [mockPackedOrder],
    cart: [],
    loading: false,
    updateOrderStatus: mockUpdateOrderStatus,
    updateOrder: mockUpdateOrder,
    getCartItemCount: () => 0,
    getCartTotal: () => 0,
    addToCart: vi.fn(),
    removeFromCart: vi.fn(),
    updateQuantity: vi.fn(),
    updatePrice: vi.fn(),
    clearCart: vi.fn(),
    createOrder: vi.fn(),
    softDeleteOrder: vi.fn(),
    resetAllBills: vi.fn(),
    addProduct: mockAddProduct,
    updateProduct: mockUpdateProduct,
    deleteProduct: vi.fn(),
  }),
}));

describe("Fuzzy Subsequence Product Search", () => {
  it("matches non-consecutive letters in order and rejects missing or out-of-order characters", () => {
    expect(matchesFuzzySubsequence("Chocolates", "cla")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "chc")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "cts")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "cho")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "chot")).toBe(true);

    // Case-insensitive and whitespace-normalized
    expect(matchesFuzzySubsequence("Chocolates", "  CLA  ")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "ChC")).toBe(true);
    expect(matchesFuzzySubsequence("Dark   Chocolates", "drk chc")).toBe(true);

    // Missing or wrong order
    expect(matchesFuzzySubsequence("Chocolates", "xyz")).toBe(false);
    expect(matchesFuzzySubsequence("Chocolates", "acl")).toBe(false);
    expect(matchesFuzzySubsequence("Chocolates", "tsc")).toBe(false);
    expect(matchesFuzzySubsequence("Chocolates", "chocolatess")).toBe(false);

    // Empty query matches all
    expect(matchesFuzzySubsequence("Chocolates", "")).toBe(true);
    expect(matchesFuzzySubsequence("Chocolates", "   ")).toBe(true);
  });

  it("TakingOrder supports fuzzy subsequence search across categories and keeps All selected on clear", () => {
    render(
      <MemoryRouter>
        <TakingOrder />
      </MemoryRouter>,
    );

    // Select Drinks category first
    const drinksBtn = screen.getByRole("button", { name: "Drinks" });
    fireEvent.click(drinksBtn);
    expect(screen.queryByText("Chocolates")).not.toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search products...");
    fireEvent.focus(searchInput);

    // Focusing search switches to All
    const allBtn = screen.getByRole("button", { name: "All" });
    expect(allBtn.className).toContain("bg-primary");

    for (const query of ["cla", "chc", "cts", "cho", "chot", "CLA"]) {
      fireEvent.change(searchInput, { target: { value: query } });
      expect(screen.getByText("Chocolates")).toBeInTheDocument();
    }

    // Cross-category match: "cc" matches both "Chocolates" (Snacks) and "Cold Coffee" (Drinks)
    fireEvent.change(searchInput, { target: { value: "cc" } });
    expect(screen.getByText("Chocolates")).toBeInTheDocument();
    expect(screen.getByText("Cold Coffee")).toBeInTheDocument();

    // Non-matching query
    fireEvent.change(searchInput, { target: { value: "xyz" } });
    expect(screen.queryByText("Chocolates")).not.toBeInTheDocument();

    // Clearing search keeps All selected and restores all products
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(allBtn.className).toContain("bg-primary");
    expect(screen.getByText("Chocolates")).toBeInTheDocument();
    expect(screen.getByText("Cold Coffee")).toBeInTheDocument();
  });

  it("ProductSelector searchOnly mode supports fuzzy subsequence matching", () => {
    const onSelect = vi.fn();
    render(
      <ProductSelector products={mockProducts} onSelect={onSelect} searchOnly />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    const input = screen.getByPlaceholderText("Search product by name...");

    fireEvent.change(input, { target: { value: "cla" } });
    expect(screen.getByText("Chocolates")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "cts" } });
    expect(screen.getByText("Chocolates")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "acl" } });
    expect(screen.getByText("No product found.")).toBeInTheDocument();
  });
});

describe("Global Price Editing — Allow Zero and Empty Input", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("CartItemComponent allows clearing price completely, replacing it, and saving 0", () => {
    const onUpdatePrice = vi.fn();
    render(
      <CartItemComponent
        item={{ product: mockProducts[0], quantity: 2 }}
        onUpdateQuantity={vi.fn()}
        onUpdatePrice={onUpdatePrice}
        onRemove={vi.fn()}
        isPriceEditMode
      />,
    );

    const priceInput = screen.getByLabelText(
      "Price for Chocolates",
    ) as HTMLInputElement;
    expect(priceInput.value).toBe("45");

    // Backspace digit by digit: 45 -> 4 -> ""
    fireEvent.focus(priceInput);
    fireEvent.change(priceInput, { target: { value: "4" } });
    expect(priceInput.value).toBe("4");
    expect(onUpdatePrice).toHaveBeenLastCalledWith("p1", 4);

    fireEvent.change(priceInput, { target: { value: "" } });
    expect(priceInput.value).toBe("");
    expect(onUpdatePrice).toHaveBeenLastCalledWith("p1", 0);

    // Replace with 20
    fireEvent.change(priceInput, { target: { value: "20" } });
    expect(priceInput.value).toBe("20");
    expect(onUpdatePrice).toHaveBeenLastCalledWith("p1", 20);

    // Enter 0 manually
    fireEvent.change(priceInput, { target: { value: "0" } });
    expect(priceInput.value).toBe("0");
    expect(onUpdatePrice).toHaveBeenLastCalledWith("p1", 0);

    // Clear and blur normalizes to 0
    fireEvent.change(priceInput, { target: { value: "" } });
    fireEvent.blur(priceInput);
    expect(priceInput.value).toBe("0");
    expect(onUpdatePrice).toHaveBeenLastCalledWith("p1", 0);
  });

  it("Billing Finalize Bill allows setting item price to 0 and saving the bill", async () => {
    render(
      <MemoryRouter>
        <Billing />
      </MemoryRouter>,
    );

    // Open the packed order
    fireEvent.click(screen.getByText("Asha"));

    // Enter Edit Prices mode
    fireEvent.click(screen.getByTitle("Edit Prices"));

    const priceInput = screen.getByLabelText(
      "Price for Chocolates",
    ) as HTMLInputElement;
    expect(priceInput.value).toBe("45");

    // Clear completely and set to 0
    fireEvent.focus(priceInput);
    fireEvent.change(priceInput, { target: { value: "" } });
    expect(priceInput.value).toBe("");

    fireEvent.change(priceInput, { target: { value: "0" } });
    expect(priceInput.value).toBe("0");

    // Save Changes
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(mockUpdateOrder).toHaveBeenCalledWith(
        "ord-1",
        [
          expect.objectContaining({
            product: mockProducts[0],
            quantity: 2,
            overriddenPrice: 0,
          }),
        ],
        0,
      );
    });
  });

  it("ProductManagement allows adding and editing a product with price 0 and supports fuzzy search", async () => {
    render(
      <MemoryRouter>
        <ProductManagement />
      </MemoryRouter>,
    );

    // Fuzzy search
    const searchInput = screen.getByPlaceholderText("Search products...");
    fireEvent.change(searchInput, { target: { value: "cla" } });
    expect(screen.getByText("Chocolates")).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: "" } });

    // Add product with price 0
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    fireEvent.change(screen.getByPlaceholderText("Enter product name"), {
      target: { value: "Free Sample" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter category"), {
      target: { value: "Promo" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter price"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/i }));

    await waitFor(() => {
      expect(mockAddProduct).toHaveBeenCalledWith({
        name: "Free Sample",
        price: 0,
        costPrice: 0,
        category: "Promo",
      });
    });

    // Edit existing product price from 45 to 0
    fireEvent.click(screen.getByRole("button", { name: "Edit Chocolates" }));
    const editPriceInput = screen.getByPlaceholderText(
      "Enter price",
    ) as HTMLInputElement;
    expect(editPriceInput.value).toBe("45");

    fireEvent.change(editPriceInput, { target: { value: "" } });
    expect(editPriceInput.value).toBe("");

    fireEvent.change(editPriceInput, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: /^Update$/i }));

    await waitFor(() => {
      expect(mockUpdateProduct).toHaveBeenCalledWith("p1", {
        name: "Chocolates",
        price: 0,
        costPrice: 30,
        category: "Snacks",
      });
    });
  });
});
