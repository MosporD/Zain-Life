package com.personal.lifeplanner;

import com.getcapacitor.Plugin;
import java.util.Arrays;
import java.util.List;

/** Zain Life's own plugins: Microsoft (work account) sign-in and the company step challenge check.
 *  Each brand has its own BrandPlugins (brands/<id>/android/java), and MainActivity registers its list. */
final class BrandPlugins {
    static final List<Class<? extends Plugin>> LIST = Arrays.asList(MsAuthPlugin.class, ChallengePlugin.class);
    private BrandPlugins() {}
}
