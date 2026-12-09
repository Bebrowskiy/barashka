package ru.barashka.mobile;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(AndroidMediaSessionPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
