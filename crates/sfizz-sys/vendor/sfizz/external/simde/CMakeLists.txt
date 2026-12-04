# Vendored SIMDe headers (upstream simde is meson-first; sfizz only adds this
# directory to its include path). This file exists so sfizz's
# git_submodule_check() passes in a source checkout without git metadata.
cmake_minimum_required(VERSION 3.15)
project(sfizz_vendor_simde LANGUAGES C)
