package com.personal.lifeplanner;

import com.getcapacitor.Plugin;
import java.util.Collections;
import java.util.List;

/** MyLifePlanner has no plugins of its own ; other brands keep theirs in brands/<id>/android/java.
 *  Each brand has its own BrandPlugins (brands/<id>/android/java), and MainActivity registers its list. */
final class BrandPlugins {
    static final List<Class<? extends Plugin>> LIST = Collections.emptyList();
    private BrandPlugins() {}
}
