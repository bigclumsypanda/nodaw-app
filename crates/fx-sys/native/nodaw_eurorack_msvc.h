// Forced into every Eurorack unit on MSVC: drops stmlib's GCC/Clang-only `__attribute__((always_inline))`.
#pragma once

#define __attribute__(attributes)
