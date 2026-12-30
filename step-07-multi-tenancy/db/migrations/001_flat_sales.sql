-- Fictional spreadsheet: one row per line except one packed row.
CREATE SCHEMA staging;
CREATE TABLE staging.flat_sales (
  org_id text NOT NULL, source_row bigint NOT NULL,
  order_id text NOT NULL, order_date date NOT NULL,
  customer_id text NOT NULL, customer_name text NOT NULL,
  customer_email text NOT NULL, customer_city text NOT NULL,
  product_ids text NOT NULL, product_names text NOT NULL,
  category_ids text NOT NULL, category_names text NOT NULL,
  quantities text NOT NULL, catalog_prices text NOT NULL, sale_prices text NOT NULL,
  PRIMARY KEY (org_id, source_row)
);
WITH customers(id,name,email,city) AS (
 VALUES ('C01','North Branch','north@example.test','Lahore'),
 ('C02','Harbor Retail','harbor@example.test','Karachi'),
 ('C03','Hillside Foods','hillside@example.test','Islamabad'),
 ('C04','Valley Store','valley@example.test','Gujranwala')
), products(id,name,category_id,category_name,price) AS (
 VALUES ('P01','Tea 500g','CAT01','Beverages',650.00),
 ('P02','Coffee 250g','CAT01','Beverages',1350.00),
 ('P03','Rice 5kg','CAT02','Pantry',1900.00),
 ('P04','Lentils 1kg','CAT02','Pantry',420.00),
 ('P05','Dish Soap','CAT03','Household',290.00)
), rows AS (
 SELECT m, n, l, 'ORD-'||lpad(((m-1)*4+n)::text,3,'0') order_id,
 make_date(2026,m,5+n*4) order_date,
 'C'||lpad(((m+n)%4+1)::text,2,'0') cid,
 'P'||lpad(((m+n+l)%5+1)::text,2,'0') pid, ((m+n+l)%7+1)::text qty
 FROM generate_series(1,12) m CROSS JOIN generate_series(1,4) n CROSS JOIN generate_series(1,2) l
)
 , prepared AS (
 SELECT row_number() over(order by m,n,l) AS source_row,r.order_id,r.order_date,
 c.id AS customer_id,c.name AS customer_name,c.email AS customer_email,
 CASE WHEN c.id='C01' AND m<=3 THEN 'Karachi' ELSE c.city END AS customer_city,
 p.id AS product_id,p.name AS product_name,p.category_id,p.category_name,r.qty,p.price::text AS catalog_price,
 (p.price * CASE WHEN m<=6 THEN 0.90 ELSE 1 END)::numeric(12,2)::text AS sale_price
 FROM rows r JOIN customers c ON c.id=r.cid JOIN products p ON p.id=r.pid
), packed AS (
 SELECT CASE WHEN source_row=2 THEN 1 ELSE source_row END AS spreadsheet_row,* FROM prepared
)
-- Group the first two order lines to create one deliberately non-atomic cell.
INSERT INTO staging.flat_sales
SELECT 'demo-company',spreadsheet_row,order_id,order_date,customer_id,customer_name,customer_email,customer_city,
 string_agg(product_id,'|' ORDER BY source_row),string_agg(product_name,'|' ORDER BY source_row),
 string_agg(category_id,'|' ORDER BY source_row),string_agg(category_name,'|' ORDER BY source_row),
 string_agg(qty,'|' ORDER BY source_row),string_agg(catalog_price,'|' ORDER BY source_row),
 string_agg(sale_price,'|' ORDER BY source_row)
FROM packed GROUP BY spreadsheet_row,order_id,order_date,customer_id,customer_name,customer_email,customer_city;
