import { VersionInfo, IMPOSSIBLE } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.1.0:4',
  releaseNotes: {
    en_US:
      'Requires StartOS 0.4.3 or later. A website can now be served from a folder on a StartOS shared volume: give Start9 Pages access to the volume under Shared Volumes, then choose Shared volume as the Source in Manage Websites. Start9 Pages only reads the files, even with read/write access. Renaming the volume needs no change to the website. A Shared Volumes health check lists the volumes Start9 Pages can read and any that are not available.',
    es_ES:
      'Requiere StartOS 0.4.3 o posterior. Ahora un sitio web puede servirse desde una carpeta en un volumen compartido de StartOS: dé a Start9 Pages acceso al volumen en Volúmenes compartidos y luego elija Volumen compartido como Fuente en Administrar sitios web. Start9 Pages solo lee los archivos, incluso con acceso de lectura y escritura. Cambiar el nombre del volumen no requiere ningún cambio en el sitio web. Una comprobación de estado Volúmenes compartidos enumera los volúmenes que Start9 Pages puede leer y los que no están disponibles.',
    de_DE:
      'Erfordert StartOS 0.4.3 oder neuer. Eine Website kann jetzt aus einem Ordner auf einem geteilten StartOS-Volume ausgeliefert werden: Geben Sie Start9 Pages unter Geteilte Volumes Zugriff auf das Volume und wählen Sie dann unter Websites verwalten Geteiltes Volume als Quelle. Start9 Pages liest die Dateien nur, auch mit Lese- und Schreibzugriff. Eine Umbenennung des Volumes erfordert keine Änderung an der Website. Eine Statusprüfung Geteilte Volumes listet die Volumes auf, die Start9 Pages lesen kann, und alle, die nicht verfügbar sind.',
    pl_PL:
      'Wymaga StartOS 0.4.3 lub nowszego. Strona może teraz być serwowana z folderu na woluminie współdzielonym StartOS: przyznaj Start9 Pages dostęp do woluminu w sekcji Woluminy współdzielone, a następnie wybierz Wolumin współdzielony jako Źródło w Zarządzaj stronami. Start9 Pages tylko odczytuje pliki, nawet z dostępem do odczytu i zapisu. Zmiana nazwy woluminu nie wymaga żadnej zmiany w stronie. Sprawdzenie stanu Woluminy współdzielone wymienia woluminy, które Start9 Pages może odczytać, oraz te, które są niedostępne.',
    fr_FR:
      "Nécessite StartOS 0.4.3 ou une version ultérieure. Un site web peut désormais être servi depuis un dossier d'un volume partagé StartOS : donnez à Start9 Pages l'accès au volume sous Volumes partagés, puis choisissez Volume partagé comme Source dans Gérer les sites web. Start9 Pages ne fait que lire les fichiers, même avec un accès en lecture et écriture. Renommer le volume ne nécessite aucune modification du site web. Un contrôle d'état Volumes partagés liste les volumes que Start9 Pages peut lire et ceux qui ne sont pas disponibles.",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
