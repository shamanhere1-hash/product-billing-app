import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ProductCard } from "@/components/ProductCard";
import Billing from "@/pages/Billing";
import TakingOrder from "@/pages/TakingOrder";
import { generateBillPdf } from "@/lib/billPdf";
import { format } from "date-fns";

const mockUpdateOrderStatus = vi.fn().mockResolvedValue(undefined);
const mockUpdateOrder = vi.fn().mockResolvedValue(true);

const mockProducts = [
  {
    id: "p1",
    name: "Brass Valve",
    price: 120,
    costPrice: 80,
    category: "Plumbing",
  },
  {
    id: "p2",
    name: "Green Guard",
    price: 90,
    costPrice: 60,
    category: "Drinks",
  },
  {
    id: "p3",
    name: "Pomegranate",
    price: 45,
    costPrice: 35,
    category: "Grocery",
  },
  {
    id: "p4",
    name: "Grocery Item",
    price: 60,
    costPrice: 40,
    category: "Grocery",
  },
  {
    id: "p5",
    name: "Guard",
    price: 110,
    costPrice: 75,
    category: "Hardware",
  },
];

const mockProduct = mockProducts[0];

const today = new Date();
const expectedOrderNumber = `PH-${format(today, "yyMMdd")}001`;

const mockPackedOrder = {
  id: "ord-1",
  orderNumber: expectedOrderNumber,
  customerName: "Suresh",
  total: 240,
  createdAt: today,
  status: "packed" as const,
  items: [{ product: mockProduct, quantity: 2 }],
};

vi.mock("@/context/BillingContext", () => ({
  BillingProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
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
    addProduct: vi.fn(),
    updateProduct: vi.fn(),
    deleteProduct: vi.fn(),
  }),
}));

describe("Three Targeted Improvements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ProductCard displays minus beside plus when selected and prevents parent tile click", () => {
    const onAdd = vi.fn();
    const onDecrease = vi.fn();

    render(
      <ProductCard
        product={mockProduct}
        onAdd={onAdd}
        onDecrease={onDecrease}
        quantity={2}
      />,
    );

    const minusBtn = screen.getByRole("button", {
      name: /Decrease Brass Valve quantity/i,
    });
    const plusBtn = screen.getByRole("button", {
      name: /Increase Brass Valve quantity/i,
    });

    fireEvent.click(minusBtn);
    expect(onDecrease).toHaveBeenCalledTimes(1);
    expect(onDecrease).toHaveBeenCalledWith(mockProduct);
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.click(plusBtn);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("generates a valid customer-named PDF containing PH SUPPLIES, bill number, date, customer, items, and total", async () => {
    const { blob, file, filename } = generateBillPdf(mockPackedOrder);

    expect(filename).toBe("Suresh.pdf");
    expect(file.type).toBe("application/pdf");
    expect(blob.size).toBeGreaterThan(200);

    expect(
      generateBillPdf({ ...mockPackedOrder, customerName: "Rahul Kumar" }).filename,
    ).toBe("Rahul Kumar.pdf");
    expect(
      generateBillPdf({ ...mockPackedOrder, customerName: "Shaman / 123" }).filename,
    ).toBe("Shaman 123.pdf");
    expect(
      generateBillPdf({ ...mockPackedOrder, customerName: "" }).filename,
    ).toBe("Customer.pdf");

    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("PH SUPPLIES");
    expect(text).toContain(expectedOrderNumber);
    expect(text).toContain(format(today, "dd/MM/yyyy"));
    expect(text).toContain("Suresh");
    expect(text).toContain("Brass Valve");
    expect(text).toContain("Rs. 240.00");
  });

  it("shares customer-named PDF via Web Share API when file sharing is supported without a phone popup or finalizing the bill", async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "share", {
      value: shareMock,
      configurable: true,
    });
    Object.defineProperty(navigator, "canShare", {
      value: canShareMock,
      configurable: true,
    });

    render(
      <MemoryRouter>
        <Billing />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText(expectedOrderNumber));
    fireEvent.click(screen.getByRole("button", { name: /WhatsApp/i }));

    expect(screen.queryByLabelText("WhatsApp Number")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledTimes(1);
    });
    const shareArg = shareMock.mock.calls[0][0];
    expect(shareArg.files).toHaveLength(1);
    expect(shareArg.files[0].name).toBe("Suresh.pdf");
    expect(shareArg.files[0].type).toBe("application/pdf");

    expect(mockUpdateOrderStatus).not.toHaveBeenCalled();
    expect(mockUpdateOrder).not.toHaveBeenCalled();
  });

  it("downloads customer-named PDF and opens WhatsApp Web fallback when file sharing is unsupported", async () => {
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, "canShare", {
      value: undefined,
      configurable: true,
    });

    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    URL.revokeObjectURL = vi.fn();

    let downloadedFilename = "";
    const origCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tagName: string) => {
        const el = origCreateElement(tagName);
        if (tagName.toLowerCase() === "a") {
          vi.spyOn(el, "click").mockImplementation(() => {
            downloadedFilename = (el as HTMLAnchorElement).download;
          });
        }
        return el;
      });

    render(
      <MemoryRouter>
        <Billing />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText(expectedOrderNumber));

    expect(screen.getByRole("button", { name: /Print/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /WhatsApp/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Finalize Order/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /WhatsApp/i }));

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        "https://web.whatsapp.com/",
        "_blank",
        "noopener,noreferrer",
      );
    });
    expect(downloadedFilename).toBe("Suresh.pdf");
    expect(mockUpdateOrderStatus).not.toHaveBeenCalled();
    expect(mockUpdateOrder).not.toHaveBeenCalled();

    createElementSpy.mockRestore();
    openSpy.mockRestore();
    URL.createObjectURL = origCreateObjectUrl;
    URL.revokeObjectURL = origRevokeObjectUrl;
  });

  it("switches to All category when search bar is focused and matches substring anywhere in product names", () => {
    render(
      <MemoryRouter>
        <TakingOrder />
      </MemoryRouter>,
    );

    const allButton = screen.getByRole("button", { name: "All" });
    const drinksButton = screen.getByRole("button", { name: "Drinks" });

    // Select Drinks category -> only Green Guard is shown
    fireEvent.click(drinksButton);
    expect(screen.getByText("Green Guard")).toBeInTheDocument();
    expect(screen.queryByText("Pomegranate")).not.toBeInTheDocument();
    expect(drinksButton.className).toContain("bg-primary");

    // Focus search bar -> automatically switches back to All
    const searchInput = screen.getByPlaceholderText("Search products...");
    fireEvent.focus(searchInput);
    expect(allButton.className).toContain("bg-primary");
    expect(screen.getByText("Pomegranate")).toBeInTheDocument();

    // Search "GR" (case-insensitive) -> matches subsequence in order across all categories
    fireEvent.change(searchInput, { target: { value: "GR" } });
    expect(screen.getByText("Green Guard")).toBeInTheDocument();
    expect(screen.getByText("Pomegranate")).toBeInTheDocument();
    expect(screen.getByText("Grocery Item")).toBeInTheDocument();
    expect(screen.getByText("Guard")).toBeInTheDocument();
    expect(screen.queryByText("Brass Valve")).not.toBeInTheDocument();

    // Clearing search keeps All selected and displays all products
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(allButton.className).toContain("bg-primary");
    expect(screen.getByText("Brass Valve")).toBeInTheDocument();
    expect(screen.getByText("Guard")).toBeInTheDocument();
  });
});
