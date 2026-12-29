import { useState } from "react";
import { Search, Package, MapPin } from "lucide-react";
import type { WarehouseItem } from "../types";

interface Props {
  items: WarehouseItem[];
  selectedItem: WarehouseItem | null;
  onSelect: (item: WarehouseItem) => void;
  demoNames?: boolean;
}

export default function ItemList({
  items,
  selectedItem,
  onSelect,
  demoNames = false,
}: Props) {
  const [search, setSearch] = useState("");

  const filteredItems = items.filter((item) =>
    `${item.name} ${item.shelf} ${item.id}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return (
    <div className="inventory-panel">
      <div className="section-heading">
        <h2>Inventory</h2>
        <span>{items.length} products</span>
      </div>

      {demoNames && <p className="empty-message">Product names are demo labels for the published SKU numbers.</p>}

      <div className="search-box">
        <Search size={18} />
        <input
          placeholder="Search item or shelf..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="item-list">
        {filteredItems.map((item) => (
          <button
            key={item.id}
            className={`inventory-item ${
              selectedItem?.id === item.id ? "selected" : ""
            }`}
            onClick={() => onSelect(item)}
          >
            <div className="item-icon">
              <Package size={23} />
            </div>

            <div className="item-info">
              <h3>{item.name}</h3>
              <p>SKU {item.id}</p>

              <p>
                <MapPin size={13} />
                Shelf {item.shelf}
              </p>

              <span className={`stock-status ${item.status}`}>
                {item.status === "low-stock"
                  ? "Low Stock"
                  : item.status === "missing"
                  ? "Missing"
                  : "Available"}
              </span>
            </div>

            <div className="item-quantity">
              <strong>{item.quantity}</strong>
              <small>units</small>
            </div>
          </button>
        ))}

        {filteredItems.length === 0 && (
          <p className="empty-message">No items found.</p>
        )}
      </div>
    </div>
  );
}
