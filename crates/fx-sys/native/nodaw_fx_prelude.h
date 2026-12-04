// Maps the global rand() to a per-instance generator the shims reseed, so renders do not depend on creation order.
#ifndef NODAW_FX_PRELUDE_H
#define NODAW_FX_PRELUDE_H

#include <cstdlib>

extern "C" int nodaw_fx_rand(void);

// Standard headers included later spell it `std::rand()`.
namespace std
{
using ::nodaw_fx_rand;
}

#define rand() nodaw_fx_rand()

#endif
