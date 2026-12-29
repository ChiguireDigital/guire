-- Libro de Reclamaciones Virtual (Worker 0.4.30 / next.32): public legal claim sheets.
-- Rows are created only through POST /api/legal/claims (no public listing/read endpoint).
CREATE TABLE IF NOT EXISTS legal_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  claim_type TEXT NOT NULL,
  consumer_name TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  doc_number TEXT NOT NULL,
  consumer_email TEXT NOT NULL,
  consumer_phone TEXT NOT NULL,
  consumer_address TEXT NOT NULL,
  is_minor INTEGER NOT NULL DEFAULT 0,
  rep_name TEXT,
  rep_doc_number TEXT,
  rep_email TEXT,
  rep_phone TEXT,
  rep_address TEXT,
  service TEXT NOT NULL,
  amount TEXT NOT NULL,
  detail TEXT NOT NULL,
  request_text TEXT NOT NULL,
  accepted_terms INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  created_local TEXT NOT NULL,
  email_status TEXT NOT NULL DEFAULT 'pending',
  email_message_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_legal_claims_created ON legal_claims(created_at);
