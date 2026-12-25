// OSA standalone shim for @hatch/space-sdk/fields.
// In the Muse runtime actionFields is a compile-time macro marking
// form fields bound to action inputs. Standalone, it returns stable
// field props (name + data attribute) via a nested proxy, so the
// exported components spread {...FIELDS.action.field} unchanged.
export function actionFields<T = unknown>(): any {
  const field = (path: string): any =>
    new Proxy(
      { name: path, "data-osa-field": path },
      {
        get(target, prop) {
          if (prop in target) return (target as any)[prop];
          if (typeof prop === "string") return field(`${path}.${prop}`);
          return undefined;
        },
      },
    );
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === "string") return field(prop);
        return undefined;
      },
    },
  );
}
