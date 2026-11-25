package com.onrender.puriflow_logistics.twa;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        /* V10.1 A1: "Set up this phone" (location all the time, battery, notifications, the app's version). */
        registerPlugin(PhoneSetupPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
