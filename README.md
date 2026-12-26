# Pompes 365

Une pompe le 1er janvier 2027, deux le 2, et ainsi de suite jusqu'à 365 le 31 décembre.
Le premier qui abandonne paie le resto.

L'app te filme avec la caméra selfie, suit ton corps, compte tes pompes toute seule et prépare
une vidéo d'une minute trente au plus, à envoyer à ton ami.

## Installer l'app (iOS 16.4 ou plus récent)

1. Ouvre le lien de l'app dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Ouvre l'app depuis sa nouvelle icône et autorise la caméra.

C'est gratuit, sans compte et sans date d'expiration. Fais-le bien depuis l'icône : les pompes
comptées dans Safari ne sont pas partagées avec l'app installée.

## Chaque jour

1. Pose l'iPhone debout au sol, face à toi, à 1,50 m environ, et touche **Filmer**.
2. Fais tes pompes. **Pause** pour souffler ou finir plus tard : tout s'additionne jusqu'à minuit.
3. Touche **Envoyer** et choisis ton ami dans la fenêtre de partage.

## Le rappel de 20 h

À faire une seule fois.

1. Dans l'app, sur chaque téléphone : **Réglages › Activer les rappels**, puis **Copier le code de ce téléphone**.
2. Dans ce dépôt : **Settings › Secrets and variables › Actions › New repository secret**.
   Nom : `ABONNEMENTS`. Valeur : les codes des deux téléphones, un par ligne.
3. Pour essayer : **Actions › Rappel de 20 h › Run workflow**.

Un code donne le droit d'envoyer des notifications à un téléphone : ne le publie pas ailleurs que
dans ce secret. Le secret `VAPID_PRIVATE` contient la clé d'envoi.

## Bon à savoir

- Les vidéos et les comptes restent sur le téléphone. Rien n'est envoyé ailleurs que par le bouton Envoyer.
- Supprimer l'icône de l'écran d'accueil efface les comptes.
- iOS peut redemander l'accès à la caméra à l'ouverture.
- iOS oblige à afficher une notification à chaque rappel : si la vidéo est déjà partie, le message te félicite.

## Pour les curieux

Pas d'étape de construction : GitHub Pages sert ces fichiers tels quels. Tests : `npm test`.
Le suivi du corps vient de [MediaPipe](https://ai.google.dev/edge/mediapipe) et l'écriture du MP4 de
[mp4-muxer](https://github.com/Vanilagy/mp4-muxer) ; leurs licences sont dans `vendor/`.
