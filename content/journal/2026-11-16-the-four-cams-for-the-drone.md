---
title: The FOUR cams for the DRONE
date: 2026-11-16T18:00:00.000Z
minutes: 165
phase: forest
cover: /journal/entry-mxastdlj/mxastsvfb2c587.webp
---

# The FOUR cams for the DRONE

Hellllo time for a new journal!!

Great news, the 4 AR0234 mono camera modules from AU-STAR are paid and on their way!! So now the next big part is the software side, and there begins the first problem: there is no ready Jetson driver for these modules, that means I gotta write them myself

But fortunately Nancy from AU-STAR sent me the init file. Thats basicly a long list of registers that you write into the sensor one after the other, so it starts outputting a video stream. If even one value is wrong you just get a black image or nothing at all. So before I write any driver code I wanted to understand every single line of it

![Figure 1](/journal/entry-mxastdlj/mxastsvfb2c587.webp)

I never read a sensor init file before, so I let Claude parse the file for me with a small script to calculate all the clocks from the PLL registers. Doing that by hand for 200 lines would have taken forever!!

The first thing we found is that the file has two blocks: the first one is a default init with 4 lanes and RAW10; the second one starts at line 173 and overwrites the first one, so at the end only the second one counts.

The second block runs with a 24 MHz input clock, where the PLL goes up to 720 MHz and that gives 720 Mbps per lane, whcih fits to the file name. It uses 2 MIPI lanes and 1920x1200 pixels.

Then the problems started. The timing registers have a line length of 612 and a frame length of 1220 at a 90 MHz pixel clock. With the formula from the datasheet that gives about 120 fps and not 60 like the file name says. And 120 fps would need around 2,2 Gbit/s, but 2 lanes at 720 Mbps with 8 bit only carry 1,44 Gbit/s. So something didnt add up.

The next problem is that the file is RAW8 and not RAW10 (register 0x31AC = 0x0808). For the navigation cams 8 bit is maybe ok. But for the beetle cams with the 730nm and 850nm filters I really want 10 bit, beacuse the whole detection is about tiny differences in brightness.

RAW10 at 60 fps needs about 1,4 Gbit/s, what means that with 720 Mbps lanes thats 96% of what the lanes can carry, which is wayyy to tight. So it needs about 900 Mbps per lane, and thats exactly the max the AR0234 can do.

The third problem is the synchronization: the file is free running, but for stereo the two navigation cams have to take the picture at EXACTLY the same moment. Otherwise the depth is wrong as soon as the drone moves. So I need a trigger mode to sync the cams!

AND lastly, the file turns on a lens shading correction (register 0x3780). The values where probably made for a different lens, and I use the 95° M12 lens. So no idea if they fit.


---

The next question was if my carrier board (Forecr DSBOARD-ORNX) can even do 2 lanes per camera. On the Forecr page the lower connectors (CAM0 and CAM2) can do 4 or 2 lanes, and the front ones (CAM1 and CAM3) are 2 lane only.

So with 4 cameras it HAS TO BE 2 lanes per cam anyway, that fits perfect to the file. There spec table says something a bit different ("2x CSI 4-Lane or 4x CSI 2-Lane"), but both ends up at 4x 2 lanes.

On the Jetson side the Orin NX can also do 4 cameras with 2 lanes each, but I found from a forum post from someone who did exactly that with 4 AR0234. He had problems running all of them at the same time, but that was the device tree config and not the hardware. In the device tree you set the lanes for every camera.

What I didnt find is any trigger or sync pin on the CSI connectors of the carrier. The AR0234 needs a TRIG signal, so that probably has to come from a GPIO. Thats a question for Forecr.

---

I wrote Nancy back with all of these questions, and she answered SOOOO fast (Great support!!!)

The real framerate is 60 fps, she sent a screenshot from there test tool to show it. So our calculation from the registers was wrong.....

The trigger mode I have to set up myself with the chip datasheet. The lens shading can be turned off, for black and white it doesnt change anything. The clock is configured to 24M like I need it

And the best part: they made a RAW10 version with 900 Mbps per lane just for me :D

![Figure 2](/journal/entry-mxastdlj/mxasttgcd6ec19.webp)

So now I have a RAW10, 2 lane, 60 fps init file that should work with my carrier board!!

Happy with the progress today. Next for the cameras is reading the AR0234 datasheet for the trigger mode and figuring out how the trigger signal gets from the Jetson to both cameras at the same time. thats gonna be a lot fun T-T

See ya later!
