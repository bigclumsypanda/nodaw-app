#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <new>

#include "nodaw_fx_common.h"

namespace
{
thread_local uint32_t randState = 1;

#ifdef NODAW_FX_ALLOC_GUARD
thread_local bool guarded = false;
std::atomic<unsigned long long> guardedAllocations{0};
#endif
} // namespace

void nodaw_fx_reseed() { randState = 1; }

NodawFxGuard::NodawFxGuard()
{
#ifdef NODAW_FX_ALLOC_GUARD
    guarded = true;
#endif
}

NodawFxGuard::~NodawFxGuard()
{
#ifdef NODAW_FX_ALLOC_GUARD
    guarded = false;
#endif
}

extern "C"
{
    int nodaw_fx_rand(void)
    {
        // Positive and below 2^31: `rand() * UINT32_MAX` stays above Airwindows' 16386 dither floor, `rand() / RAND_MAX` in 0..1.
        randState = randState * 1103515245u + 12345u;

        return static_cast<int>((randState >> 1) % static_cast<uint32_t>(RAND_MAX)) | 1;
    }

    void nodaw_fx_guard_probe(void)
    {
        NodawFxGuard guard;
        // Explicit calls: a new-expression pair may be elided by the compiler.
        void *probe = ::operator new(sizeof(int));

        ::operator delete(probe);
    }

    unsigned long long nodaw_fx_guarded_allocations(void)
    {
#ifdef NODAW_FX_ALLOC_GUARD
        return guardedAllocations.load();
#else
        return 0;
#endif
    }
}

// Counts operator new/delete only; build.rs refuses vendored sources that call the C allocator directly.
#ifdef NODAW_FX_ALLOC_GUARD
namespace
{
void *guardedAllocate(std::size_t size)
{
    if (guarded)
        guardedAllocations.fetch_add(1);

    void *pointer = std::malloc(size == 0 ? 1 : size);

    if (pointer == nullptr)
        throw std::bad_alloc();

    return pointer;
}

void guardedRelease(void *pointer) noexcept
{
    if (guarded && pointer != nullptr)
        guardedAllocations.fetch_add(1);

    std::free(pointer);
}
} // namespace

void *operator new(std::size_t size) { return guardedAllocate(size); }
void *operator new[](std::size_t size) { return guardedAllocate(size); }
void *operator new(std::size_t size, const std::nothrow_t &) noexcept
{
    try
    {
        return guardedAllocate(size);
    }
    catch (...)
    {
        return nullptr;
    }
}
void *operator new[](std::size_t size, const std::nothrow_t &) noexcept
{
    try
    {
        return guardedAllocate(size);
    }
    catch (...)
    {
        return nullptr;
    }
}
void operator delete(void *pointer) noexcept { guardedRelease(pointer); }
void operator delete[](void *pointer) noexcept { guardedRelease(pointer); }
void operator delete(void *pointer, std::size_t) noexcept { guardedRelease(pointer); }
void operator delete[](void *pointer, std::size_t) noexcept { guardedRelease(pointer); }
#endif
