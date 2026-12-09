# GORA Playground (VR only)

## Put it online (GitHub Pages)
1. Upload everything in this folder (index.html, game.js, assets/) to a GitHub repo.
2. Settings > Pages > Deploy from branch > main / root.
3. Open the https://<you>.github.io/<repo>/ link in your Quest browser and press ENTER VR.
   (Browsers need one tap to start VR; after that it's loading screen -> game.)

## Controls
Hands walk you like Gorilla Tag.
Trigger = index finger · Grip = middle fingers · A/X/B/Y or thumb on stick = thumb
Click LEFT STICK = settings (point with right hand, pull trigger)
Y = mic on/off · Right stick = turn (snap / smooth / off in settings)

## Settings (saved on the headset)
Height, arm length, master / voice / effects volume, microphone on/off,
mouth sensitivity, turning style, fur colour, new name, respawn.

## Rooms
Everyone joins PUBLIC. For a private room add #code to the link, e.g. .../#myfriends

## Face expressions
Settings > Expressions: Neutral, Happy, Angry, Sad, Shocked, Scared, Crying.
Pick one: 1 second later your face does it for a random 8-20 seconds (tap again to stop).
Everyone sees it. Expressions are visual only (no sounds); you can still talk over them.
The game adds eyelids, brows and mouth-corner shapes to the rig so expressions are readable.
- Quest Pro: also uses the headset's face sensors when the browser allows it.
- Quest 2 / 3 / 3S: no face cameras, so your mouth follows your voice and you blink on your own.

## Health, falls and gore
Health is 100 (shown on your left wrist). It slowly heals after 15 s without damage.
Fall damage is measured from the highest point since you last touched anything:
- 20 m+: 30 damage and you ragdoll (bouncy) for 3 s
- 30 m+: 10% chance a hand comes off
- 50 m+: 70 damage, 5 s ragdoll, nosebleed, 20% chance a hand comes off
- 80 m+: death, 40% chance a hand comes off
When you die your body stays as a corpse for 4 minutes, then sinks away. You respawn after a few seconds.
Lost hands come back when you respawn (or press Respawn in settings).
Drop tower: behind the mirror. Touch a pad at its base with your hand to go up to 20 / 30 / 50 / 80 / 100 m.
Sounds: BloodWound (any fall damage), Limb_comes_off (hand), Major_Part_Comes_off (death).
