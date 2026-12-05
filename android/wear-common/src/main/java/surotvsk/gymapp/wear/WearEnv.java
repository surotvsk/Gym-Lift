package surotvsk.gymapp.wear;

/** Čas, počet štartov a identifikátory pre čistú logiku denníka (testy dosadzujú pevné hodnoty). */
public interface WearEnv {
    long wall();
    /** Počet štartov zariadenia; záporné číslo = neznáme. */
    int boot();
    /** Monotónne hodiny od štartu zariadenia (ms), nemenia sa zmenou času; platí len v rámci jedného štartu. */
    long elapsed();
    String uuid();
}
