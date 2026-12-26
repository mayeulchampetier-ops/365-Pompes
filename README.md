# Pompes 365

Une pompe le 1er janvier 2027, deux le 2, et ainsi de suite jusqu'à 365 le 31 décembre.
Le premier qui abandonne paie le resto.

L'app te filme avec la caméra selfie, suit ton corps, compte tes pompes toute seule et prépare
une vidéo d'une minute trente au plus, à envoyer à ton ami.

## Préparer son iPhone (iOS 18 ou plus récent)

L'app s'ouvre dans **Safari**. Pas d'icône à installer : depuis une icône de l'écran d'accueil, l'iPhone
redemande la caméra à chaque ouverture ([limite connue](https://bugs.webkit.org/show_bug.cgi?id=327237)).

1. Ouvre le lien de l'app dans Safari. Dans la barre d'adresse, touche le bouton de menu de la page, puis
   **Réglages du site web**, et mets **Appareil photo** sur **Autoriser**.
2. Dans l'app, touche **Copier l'adresse et créer**. Ajoute l'action **Ouvrir l'URL**, colle
   l'adresse et nomme le raccourci « Pompes ».
3. Appuie longtemps sur l'écran verrouillé, puis **Personnaliser**. Retire la lampe torche ou l'appareil
   photo, touche **+** et choisis le raccourci.

Ce bouton ouvre l'app sur la caméra, prête à filmer. Sous iOS 16.4 et 17, l'app marche aussi, mais sans
bouton sur l'écran verrouillé.

## Chaque jour

1. Pose l'iPhone debout au sol, face à toi, à 1,50 m environ, et touche le gros bouton orange.
2. Fais tes pompes. Touche-le à nouveau pour souffler ou finir plus tard : tout s'additionne jusqu'à minuit.
3. Touche l'avion en papier et choisis ton ami dans la fenêtre de partage. La vidéo part
   seule, et le résumé est copié : il n'y a qu'à le coller. Avec Messages, un raccourci peut retenir ton ami et
   envoyer les deux : **Réglages › Aide**.

## Bon à savoir

- Les vidéos et les comptes restent sur le téléphone. Rien n'est envoyé ailleurs que par le bouton d'envoi.
- Les pompes sur les genoux ne comptent pas. Pour que l'app les reconnaisse, pose l'iPhone au sol, bien en face.
  Si elle se trompe, un réglage permet de les compter.
- **Réglages › Supprimer la séance du jour** efface les pompes et les vidéos d'aujourd'hui.
- Effacer les données de Safari efface les comptes. Safari peut aussi le faire après sept jours sans ouvrir l'app.
- N'utilise pas la navigation privée : rien n'y est conservé.

## Pour les curieux

Pas d'étape de construction : GitHub Pages sert ces fichiers tels quels. Tests : `npm test`.
Le suivi du corps vient de [MediaPipe](https://ai.google.dev/edge/mediapipe) et l'écriture du MP4 de
[mp4-muxer](https://github.com/Vanilagy/mp4-muxer) ; leurs licences sont dans `vendor/`.
