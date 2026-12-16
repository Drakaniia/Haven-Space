-- Add optional advance_payment and floor_number to rooms (issue #102)
ALTER TABLE rooms ADD COLUMN advance_payment REAL;
ALTER TABLE rooms ADD COLUMN floor_number TEXT;
