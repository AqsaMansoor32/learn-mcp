-- Remove fields that depend on only order_id or only product_id.
CREATE TABLE staging.orders_2nf (
 org_id text NOT NULL, order_id text NOT NULL, order_date date NOT NULL,
 customer_id text NOT NULL, customer_name text NOT NULL,
 customer_email text NOT NULL, customer_city text NOT NULL,
 PRIMARY KEY(org_id,order_id)
);
INSERT INTO staging.orders_2nf
 SELECT DISTINCT org_id,order_id,order_date,customer_id,customer_name,customer_email,customer_city FROM staging.sales_1nf;
CREATE TABLE staging.products_2nf (
 org_id text NOT NULL,product_id text NOT NULL,product_name text NOT NULL,
 category_id text NOT NULL,category_name text NOT NULL,catalog_price numeric(12,2) NOT NULL CHECK(catalog_price>=0),
 PRIMARY KEY(org_id,product_id)
);
INSERT INTO staging.products_2nf
 SELECT DISTINCT org_id,product_id,product_name,category_id,category_name,catalog_price FROM staging.sales_1nf;
CREATE TABLE staging.items_2nf (
 org_id text NOT NULL,order_id text NOT NULL,line_no integer NOT NULL CHECK(line_no>0),
 product_id text NOT NULL,quantity integer NOT NULL CHECK(quantity>0),unit_price numeric(12,2) NOT NULL CHECK(unit_price>=0),
 PRIMARY KEY(org_id,order_id,line_no),
 FOREIGN KEY(org_id,order_id) REFERENCES staging.orders_2nf(org_id,order_id),
 FOREIGN KEY(org_id,product_id) REFERENCES staging.products_2nf(org_id,product_id)
);
INSERT INTO staging.items_2nf SELECT org_id,order_id,line_no,product_id,quantity,unit_price FROM staging.sales_1nf;
