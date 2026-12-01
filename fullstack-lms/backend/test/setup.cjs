// Test-only secret so modules that read env.js can be imported during tests.
// Runtime deployments must supply their own JWT_SECRET.
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test-only-secret-0123456789abcdef0123456789abcdef';
}
