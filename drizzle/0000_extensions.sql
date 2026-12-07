-- citext: case-insensitive email, so M@Example.com and m@example.com are the same account (BR-03)
CREATE EXTENSION IF NOT EXISTS citext;
