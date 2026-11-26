package com.dhag.supportchat;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SupportAppPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
