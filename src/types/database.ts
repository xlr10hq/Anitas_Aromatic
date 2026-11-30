/**
 * Sprint 0 database contract.
 *
 * Hand-written to mirror `supabase/migrations/0001` + `0002`. Regenerate with
 * `supabase gen types typescript` once the CLI is wired to the testing project,
 * then keep the exported aliases below in sync.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Enums (mirror the Postgres enum types)
// ---------------------------------------------------------------------------
export const USER_ROLES = ["admin", "editor", "viewer"] as const;
export const LOCATION_TYPES = ["main_office", "manufacturer", "distributor"] as const;
export const ITEM_TYPES = ["product", "packaging"] as const;
export const MOVEMENT_TYPES = [
  "opening_balance",
  "stock_in",
  "transfer_out",
  "transfer_in",
  "reserve",
  "dispatch",
  "packaging_used",
  "wastage",
  "damage",
  "adjustment",
] as const;
export const SUPPLIER_TYPES = ["manufacturer", "packaging_supplier"] as const;
export const PACKAGING_CATEGORIES = [
  "bottle",
  "cap",
  "dropper",
  "label",
  "box",
  "pouch",
  "other",
] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type LocationType = (typeof LOCATION_TYPES)[number];
export type ItemType = (typeof ITEM_TYPES)[number];
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export type SupplierType = (typeof SUPPLIER_TYPES)[number];
export type PackagingCategory = (typeof PACKAGING_CATEGORIES)[number];

// ---------------------------------------------------------------------------
// Row / Insert / Update types
// ---------------------------------------------------------------------------
export type UserRow = {
  id: string;
  full_name: string | null;
  job_title: string | null;
  mobile: string | null;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
};

export type UserInsert = {
  id: string;
  full_name?: string | null;
  job_title?: string | null;
  mobile?: string | null;
  email: string;
  role?: UserRole;
  is_active?: boolean;
  created_at?: string;
};

export type UserUpdate = Partial<UserInsert>;

export type StorageLocationRow = {
  id: string;
  name: string;
  location_type: LocationType;
  city: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string | null;
};

export type StorageLocationInsert = {
  id?: string;
  name: string;
  location_type: LocationType;
  city?: string | null;
  address?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type StorageLocationUpdate = Partial<StorageLocationInsert>;

export type SupplierRow = {
  id: string;
  name: string;
  supplier_type: SupplierType;
  gstin: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  lead_time_days: number | null;
  linked_location_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type SupplierInsert = {
  id?: string;
  name: string;
  supplier_type: SupplierType;
  gstin?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  lead_time_days?: number | null;
  linked_location_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type SupplierUpdate = Partial<SupplierInsert>;

export type PackagingMaterialRow = {
  id: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure: string;
  reorder_point: number;
  default_supplier_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PackagingMaterialInsert = {
  id?: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure?: string;
  reorder_point?: number;
  default_supplier_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type PackagingMaterialUpdate = Partial<PackagingMaterialInsert>;

export type BatchRow = {
  id: string;
  product_id: string;
  batch_number: string;
  mfg_date: string | null;
  expiry_date: string;
  batch_mrp: number;
  cost_price: number | null;
  created_at: string;
};

export type BatchInsert = {
  id?: string;
  product_id: string;
  batch_number: string;
  mfg_date?: string | null;
  expiry_date: string;
  batch_mrp: number;
  cost_price?: number | null;
  created_at?: string;
};

export type BatchUpdate = Partial<BatchInsert>;

export type StockMovementRow = {
  id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  location_id: string;
  movement_type: MovementType;
  quantity_change: number;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type StockMovementInsert = {
  id?: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  location_id: string;
  movement_type: MovementType;
  quantity_change: number;
  reference_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at?: string;
};

/** The ledger is append-only: no Update type is exposed on purpose. */

export type StockBalanceRow = {
  id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  location_id: string;
  on_hand: number;
  reserved: number;
  available: number;
  updated_at: string;
};

export type StockBalanceInsert = {
  id?: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  location_id: string;
  on_hand?: number;
  reserved?: number;
  updated_at?: string;
};

export type StockBalanceUpdate = {
  on_hand?: number;
  reserved?: number;
  updated_at?: string;
};

// ---------------------------------------------------------------------------
// RPC argument types
// ---------------------------------------------------------------------------
export type ExecStockMovementArgs = {
  p_item_type: ItemType;
  p_item_id: string;
  p_batch_id: string | null;
  p_location_id: string;
  p_movement_type: MovementType;
  p_quantity_change: number;
  p_reference_id?: string | null;
  p_notes?: string | null;
  p_user_id?: string | null;
};

// ---------------------------------------------------------------------------
// Supabase `Database` generic
// ---------------------------------------------------------------------------
export type Database = {
  public: {
    Tables: {
      users: {
        Row: UserRow;
        Insert: UserInsert;
        Update: UserUpdate;
        Relationships: [];
      };
      storage_locations: {
        Row: StorageLocationRow;
        Insert: StorageLocationInsert;
        Update: StorageLocationUpdate;
        Relationships: [];
      };
      suppliers: {
        Row: SupplierRow;
        Insert: SupplierInsert;
        Update: SupplierUpdate;
        Relationships: [
          {
            foreignKeyName: "suppliers_linked_location_id_fkey";
            columns: ["linked_location_id"];
            isOneToOne: true;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      packaging_materials: {
        Row: PackagingMaterialRow;
        Insert: PackagingMaterialInsert;
        Update: PackagingMaterialUpdate;
        Relationships: [
          {
            foreignKeyName: "packaging_materials_default_supplier_id_fkey";
            columns: ["default_supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      batches: {
        Row: BatchRow;
        Insert: BatchInsert;
        Update: BatchUpdate;
        Relationships: [];
      };
      stock_movements: {
        Row: StockMovementRow;
        Insert: StockMovementInsert;
        Update: never;
        Relationships: [];
      };
      stock_balances: {
        Row: StockBalanceRow;
        Insert: StockBalanceInsert;
        Update: StockBalanceUpdate;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      exec_stock_movement: {
        Args: ExecStockMovementArgs;
        Returns: StockBalanceRow;
      };
      get_my_role: {
        Args: Record<string, never>;
        Returns: UserRole | null;
      };
    };
    Enums: {
      user_role: UserRole;
      location_type: LocationType;
      item_type: ItemType;
      movement_type: MovementType;
      supplier_type: SupplierType;
      packaging_category: PackagingCategory;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Convenience aliases used by server actions.
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

// ---------------------------------------------------------------------------
// Zod validation (server actions / route handlers)
// ---------------------------------------------------------------------------
export const userRoleSchema = z.enum(USER_ROLES);
export const locationTypeSchema = z.enum(LOCATION_TYPES);
export const itemTypeSchema = z.enum(ITEM_TYPES);
export const movementTypeSchema = z.enum(MOVEMENT_TYPES);
export const supplierTypeSchema = z.enum(SUPPLIER_TYPES);
export const packagingCategorySchema = z.enum(PACKAGING_CATEGORIES);

export const uuidSchema = z.uuid("Must be a valid UUID");

/**
 * Validates the payload sent to `supabase.rpc("exec_stock_movement", payload)`.
 * `p_quantity_change` is signed: positive for stock in, negative for stock out.
 */
export const execStockMovementSchema = z.object({
  p_item_type: itemTypeSchema,
  p_item_id: uuidSchema,
  p_batch_id: uuidSchema.nullable(),
  p_location_id: uuidSchema,
  p_movement_type: movementTypeSchema,
  p_quantity_change: z
    .number()
    .int("Quantity must be a whole number")
    .refine((value) => value !== 0, "Quantity change must not be zero"),
  p_reference_id: uuidSchema.nullable().optional(),
  p_notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer").nullable().optional(),
  p_user_id: uuidSchema.nullable().optional(),
});

export type ExecStockMovementInput = z.infer<typeof execStockMovementSchema>;
