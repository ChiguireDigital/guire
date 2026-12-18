// Evita que se abra una consola en Windows en la build de release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    guire_lib::run()
}
