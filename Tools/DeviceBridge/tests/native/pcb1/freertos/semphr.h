#pragma once

#include <cassert>

using SemaphoreHandle_t = bool*;
constexpr int pdPASS = 1, pdTRUE = 1, portMAX_DELAY = -1;
inline bool* xSemaphoreCreateMutex() { static bool locked = false; return &locked; }
inline int xSemaphoreTake(bool* lock, int wait) {
  if (*lock && !wait) return 0;
  assert(!*lock);
  *lock = true;
  return pdTRUE;
}
inline void xSemaphoreGive(bool* lock) { assert(*lock); *lock = false; }
inline void vSemaphoreDelete(bool*) {}
int xTaskCreate(void (*task)(void*), const char*, int, void*, int, void*);
void vTaskDelay(int);
