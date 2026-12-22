# Motion and Loops

Read for any pixel scene that moves, and for any clip that repeats.

## Motion

Decide what moves before painting: a part that turns needs its own art and a pivot, a part that bends needs a held edge.

- **Whole pixels.** Round the root of a figure once and place every part at a whole offset from it. Parts rounded separately shimmer against each other.
- **Held steps.** Soft motion (cloth, leaves, water, smoke) changes about 6 to 12 times a second and holds in between. Pixels that change every frame without anything travelling read as boiling.
- **One cause, one driver.** Everything the wind pushes reads the same wind at its own position, with its own weight and lag. Private sine waves per object look mechanical.
- **Follow-through.** What hangs from a moving thing lags it by about a tenth of a second, overshoots once and settles.
- **Size floor.** Travel under 2 px reads as noise; a mover that crosses more than its own width in one frame strobes.
- **No pops.** Things enter from behind an occluder, from off frame or in ramp steps.
- **Flicker the flame, not the room.** A lamp's cast light stays within about 5 %; otherwise the whole wall changes colour every frame.
- **Feet follow distance, not time**: advance a walk cycle by the pixels moved.

## Closing a loop

Choose by how the motion is made, before animating:

| The motion is | Close it by |
| --- | --- |
| a function of time (waves, turning, periodic wind) | giving every period a whole number of cycles in the loop length T, noise and light breathing included; the frame at T is then the frame at 0, byte for byte |
| a simulation or a story (physics, players, particles, a day passing) | dissolving the end into the moments just before the start, as below |
| a one-time event (lights go out) | putting the event and its reverse inside the loop, or hiding the reset behind an occluder |

**Choose the window first.** Let the simulation run longer than needed and compare the moments a loop length apart: positions, directions and who holds what, or simply the pixels. Start the clip at the pair that is most alike; an exact match needs nothing more, and whatever still differs is what the dissolve hides.

**Dissolve for a simulation.** With N output frames and K dissolve frames (about a quarter of the clip, a second at most):

```text
run the scene to K frames before the start; keep those K frames as before[0..K-1]
output frames 0 .. N-K-1 as they are
output frame N-K+i = mix(scene, before[i], share (i+1)/(K+1))   for i = 0 .. K-1
```

`mix` takes each pixel whole from one of the two frames, in an ordered (Bayer) pattern, so no new colour enters the palette and a pixel that has changed over stays changed. Averaging the colours instead creates in-between tones that a 256-colour GIF or a palette snap turns into dirt. The first frame shows the same moment as before, so a still poster and the clip still match. The method needs K frames of scene before the start; where there are none, start later. When the scene itself cuts to another moment inside those K frames (a storm that resets to morning), use only the frames after that cut: the others would add a jump larger than the one being hidden. The sign of such a cut is a step that changes more pixels than the jump from the last frame to the first.

The dissolve shows two moments at once for its length: a figure in focus that stands elsewhere in the two appears twice. That is the reason to choose the window first.

## Checking the seam

Decode the delivered file, not the working frames. Count the pixels that change at every step, and at the step from the last frame back to the first.

| Seam step | Verdict |
| --- | --- |
| the frame at T is the frame at 0 byte for byte, or the step is no larger than the 95th percentile of the steps inside the clip or 1.25 times their mean, whichever is larger | passes |
| larger than that, but no larger than the largest step inside | look at it |
| larger than every step inside the clip | fails: the viewer sees the jump on every round |

Look at the last quarter and the first frames side by side as a contact sheet.

GIF stores delays in whole hundredths of a second, so rates such as 8, 12 or 30 fps get uneven delays: carry the rounding forward so that the total length stays right, or use 10, 20 or 25 fps.

A GIF is small when each frame stores only the rectangle that changed, with unchanged pixels transparent: the same 32 frames of 360×280 took 620 KB stored whole and 51 KB this way. Pillow does it when all frames share one palette; many small encoders do not, so read the frame sizes in the file. Clearing every frame (disposal 2) undoes it, and a transparent background needs that wherever something moves away: keep the background opaque when size matters. So does motion over the whole picture, such as a shimmer or a drifting sky.
