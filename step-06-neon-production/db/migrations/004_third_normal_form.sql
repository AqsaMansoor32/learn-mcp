-- Separate current customer details and category names into their own tables.
CREATE TABLE customers (
 org_id text NOT NULL, customer_id text NOT NULL, name text NOT NULL, email text NOT NULL, city text NOT NULL,
 PRIMARY KEY(org_id,customer_id), UNIQUE(org_id,email)
);
-- Resolve the intentional city conflict using latest order date; preserve raw rows as evidence.
INSERT INTO customers
 SELECT DISTINCT ON(org_id,customer_id) org_id,customer_id,customer_name,customer_email,customer_city
 FROM staging.orders_2nf ORDER BY org_id,customer_id,order_date DESC,order_id DESC;
CREATE TABLE categories (
 org_id text NOT NULL,category_id text NOT NULL,name text NOT NULL,
 PRIMARY KEY(org_id,category_id), UNIQUE(org_id,name)
);
INSERT INTO categories SELECT DISTINCT org_id,category_id,category_name FROM staging.products_2nf;
CREATE TABLE products (
 org_id text NOT NULL,product_id text NOT NULL,name text NOT NULL,category_id text NOT NULL,
 catalog_price numeric(12,2) NOT NULL CHECK(catalog_price>=0),
 PRIMARY KEY(org_id,product_id),
 FOREIGN KEY(org_id,category_id) REFERENCES categories(org_id,category_id)
);
INSERT INTO products SELECT org_id,product_id,product_name,category_id,catalog_price FROM staging.products_2nf;
CREATE TABLE orders (
 org_id text NOT NULL,order_id text NOT NULL,customer_id text NOT NULL,order_date date NOT NULL,
 PRIMARY KEY(org_id,order_id),
 FOREIGN KEY(org_id,customer_id) REFERENCES customers(org_id,customer_id)
);
INSERT INTO orders SELECT org_id,order_id,customer_id,order_date FROM staging.orders_2nf;
CREATE TABLE order_items (
 org_id text NOT NULL,order_id text NOT NULL,line_no integer NOT NULL CHECK(line_no>0),
 product_id text NOT NULL, quantity integer NOT NULL CHECK(quantity>0),
 -- This is the sale price, not the current catalog price: keep history.
 unit_price numeric(12,2) NOT NULL CHECK(unit_price>=0),
 PRIMARY KEY(org_id,order_id,line_no),
 FOREIGN KEY(org_id,order_id) REFERENCES orders(org_id,order_id),
 FOREIGN KEY(org_id,product_id) REFERENCES products(org_id,product_id)
);
INSERT INTO order_items SELECT org_id,order_id,line_no,product_id,quantity,unit_price FROM staging.items_2nf;
CREATE INDEX orders_org_date ON orders(org_id,order_date);
CREATE INDEX orders_org_customer ON orders(org_id,customer_id);
CREATE INDEX items_org_product ON order_items(org_id,product_id);
