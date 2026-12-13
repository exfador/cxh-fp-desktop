#pragma once
#include <stdint.h>
int cxh_boot(const char*, const char*, const char*);
int cxh_call(const char*, intptr_t, void*, void (*)(void*, const char*, intptr_t));
