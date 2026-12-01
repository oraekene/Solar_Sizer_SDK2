-- The margin a product takes. The column tells the quote which margin applies
-- to the headline price of that product and to its itemized parts. NULL keeps
-- the product margin.
ALTER TABLE products ADD COLUMN margin_category TEXT;
