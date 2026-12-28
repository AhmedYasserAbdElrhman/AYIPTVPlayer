export function resolve(specifier, context, nextResolve) {
    if (context.parentURL && new URL(context.parentURL).pathname.endsWith('/src/main.js') &&
        (specifier.endsWith('.css') || specifier === 'virtual:templates')) {
        return { url: 'data:text/javascript,export default {}', shortCircuit: true };
    }
    return nextResolve(specifier, context);
}
