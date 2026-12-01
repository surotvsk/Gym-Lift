package surotvsk.gymapp;

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GymHealthPlugin.class);   // Health Connect (vlastný plugin v appke)
        registerPlugin(GymBarsPlugin.class);     // farba pod stavovou a navigačnou lištou podľa témy appky
        registerPlugin(GymRestPlugin.class);     // oddych pri vypnutej obrazovke
        registerPlugin(GymPhasePlugin.class);    // konečná sekvencia rozcvičky / strečingu
        registerPlugin(GymGooglePlugin.class);   // Google účet cez Credential Manager
        registerPlugin(GymWearPlugin.class);     // schválené hodinky cez Data Layer
        super.onCreate(savedInstanceState);
        // SystemBars vlastní odsadenie pre lišty, výrez aj klávesnicu; nepridávať ďalší inset listener.
        WindowCompat.enableEdgeToEdge(getWindow());
    }
}
