-- Runs once, when the local database is first created. The website connects as this user: it can read and change
-- rows, but not the tables themselves. On Azure or AWS, make the same user with a strong password.
CREATE ROLE ceyliving_app LOGIN PASSWORD 'local_app';
