CREATE TABLE staging.sales_1nf (
  org_id text NOT NULL, order_id text NOT NULL, line_no integer NOT NULL CHECK(line_no>0),
  order_date date NOT NULL, customer_id text NOT NULL, customer_name text NOT NULL,
  customer_email text NOT NULL, customer_city text NOT NULL,
  product_id text NOT NULL, product_name text NOT NULL,
  category_id text NOT NULL, category_name text NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0), catalog_price numeric(12,2) NOT NULL CHECK(catalog_price>=0),
  unit_price numeric(12,2) NOT NULL CHECK(unit_price>=0),
  PRIMARY KEY(org_id,order_id,line_no)
);
-- Split the packed cells in parallel; preserve each original line and its price.
INSERT INTO staging.sales_1nf
SELECT f.org_id,f.order_id,row_number() over(partition by f.org_id,f.order_id order by f.source_row,u.ord)::int,
 f.order_date,f.customer_id,f.customer_name,f.customer_email,f.customer_city,
 u.pid,u.pname,u.cid,u.cname,u.qty::integer,u.cat_price::numeric(12,2),u.sale_price::numeric(12,2)
FROM staging.flat_sales f CROSS JOIN LATERAL
 unnest(string_to_array(f.product_ids,'|'),string_to_array(f.product_names,'|'),
 string_to_array(f.category_ids,'|'),string_to_array(f.category_names,'|'),
 string_to_array(f.quantities,'|'),string_to_array(f.catalog_prices,'|'),
 string_to_array(f.sale_prices,'|')) WITH ORDINALITY
 AS u(pid,pname,cid,cname,qty,cat_price,sale_price,ord);
