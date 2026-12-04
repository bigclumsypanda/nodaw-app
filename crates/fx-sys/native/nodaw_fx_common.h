#ifndef NODAW_FX_COMMON_H
#define NODAW_FX_COMMON_H

#include <cstring>
#include <new>

void nodaw_fx_reseed();

struct NodawFxGuard
{
    NodawFxGuard();
    ~NodawFxGuard();
};

// Mutable Instruments code expects zeroed firmware memory (Init leaves some state unset); macOS and MSVC heaps reuse memory.
template <typename T> T *nodaw_new_zeroed()
{
    static_assert(alignof(T) <= __STDCPP_DEFAULT_NEW_ALIGNMENT__, "over-aligned handle");

    void *memory = ::operator new(sizeof(T));

    std::memset(memory, 0, sizeof(T));

    return new (memory) T;
}

template <typename T> void nodaw_delete_zeroed(T *handle)
{
    if (handle == nullptr)
        return;

    handle->~T();
    ::operator delete(static_cast<void *>(handle));
}

#endif
