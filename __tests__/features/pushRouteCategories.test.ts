import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

/**
 * `pushRoute.category` is typed as a notification category, so a name the
 * schema lacks fails typecheck; two features claiming one category is what a
 * type cannot see, and a tap would land on whichever is listed first.
 */
describe('every declared push route has a category of its own', () => {
  const routes = STATIC_FEATURE_REGISTRY.filter(f => f.pushRoute).map(f => ({
    id: f.id,
    category: f.pushRoute!.category,
  }));

  it('finds the routes to check', () => {
    expect(routes.length).toBeGreaterThan(0);
  });

  it('gives each category at most one feature', () => {
    const used = routes.map(r => r.category);
    expect(new Set(used).size).toBe(used.length);
  });
});
