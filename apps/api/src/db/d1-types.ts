export type SqlParam = string | number | null | Uint8Array;

export interface D1Meta {
  changes: number;
  last_row_id: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: SqlParam[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<Record<string, unknown>>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<void>;
}

export interface ReceiptArchiveMessage {
  version: 1;
  matriculaId: number;
}

export interface Env {
  DB: D1Database;
  RECEIPT_QUEUE?: {
    send(message: ReceiptArchiveMessage): Promise<void>;
  };
  RECEIPT_ARCHIVE?: {
    put(key: string, value: string, options: {
      onlyIf: Headers;
      httpMetadata: { contentType: string; cacheControl: string };
    }): Promise<unknown>;
  };
  JWT_SECRET?: string;
  IZIPAY_MODE?: string;
  IZIPAY_MERCHANT_CODE?: string;
  IZIPAY_API_KEY?: string;
  IZIPAY_PUBLIC_KEY?: string;
  IZIPAY_HASH_KEY?: string;
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
}
