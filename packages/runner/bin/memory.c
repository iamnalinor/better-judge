/* Linker wrapping observes allocator failure before user code can spin on NULL. */
typedef __SIZE_TYPE__ size_t;
__attribute__((import_module("better_judge"), import_name("memory_limit")))
extern void memory_limit(double bytes);
extern void *__real_malloc(size_t);
extern void *__real_calloc(size_t,size_t);
extern void *__real_realloc(void *,size_t);
extern void *__real_aligned_alloc(size_t,size_t);
static void *checked(void *value, double requested) {
    if (!value && requested) {
        /* The host notes the limit; the trap that follows is final, and no handler can catch it. */
        memory_limit(requested);
        __builtin_trap();
    }
    return value;
}
void *__wrap_malloc(size_t n) { return checked(__real_malloc(n), n); }
void *__wrap_calloc(size_t n, size_t m) { return checked(__real_calloc(n,m), (double)n * m); }
void *__wrap_realloc(void *p, size_t n) { return checked(__real_realloc(p,n), n); }
void *__wrap_aligned_alloc(size_t a, size_t n) { return checked(__real_aligned_alloc(a,n), n); }
