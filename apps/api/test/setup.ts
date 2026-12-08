// Runs before every test file (before the app or env module is imported).
process.env.NODE_ENV = 'test';
// Always point at the test database. Without one, a placeholder lets modules load so DB suites can skip cleanly.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://unset@localhost:5432/santhe_test_unset';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-0123456789-abcdefghijklmnop';
process.env.WEB_ORIGIN ??= 'http://localhost:5180';
