LingoTrack — Generate Realistic 3D AI Character Assets and Integrate Them into Speaking

I want you to generate actual high-quality 3D character images and integrate those images into my existing LingoTrack Speaking section.

This is NOT a request to create cartoon avatars, emoji characters, CSS illustrations, or image placeholders.

I want cinematic, realistic, detailed 3D-rendered character artwork.

1. Characters to generate

Generate four individual character images:

1. Sherlock Holmes
2. Hermione Granger
3. Jack Sparrow
4. Tony Stark

Use these characters as the visual references for the AI conversation characters.

2. Image generation requirements

You MUST generate actual image files using an available image-generation capability.

Do not simply write image prompts and stop.

Do not use:

- Emojis.
- Cartoon avatars.
- Flat vector illustrations.
- CSS-generated characters.
- Generic stock avatars.
- Random images from Google.
- Placeholder URLs.
- Existing low-quality character icons.

Generate four separate high-resolution images, one for each character.

Visual style

Use:

- Cinematic realistic 3D rendering.
- Detailed facial features.
- Realistic skin textures.
- Detailed hair and clothing.
- Professional cinematic lighting.
- Realistic shadows.
- High-quality materials and textures.
- Fantasy adventure atmosphere.
- AAA video-game character rendering quality.

The characters should look like premium 3D video-game characters, not children's cartoon characters.

Character-specific direction

Sherlock Holmes

- Recognizable detective appearance.
- Classic detective coat.
- Detective cap.
- Magnifying glass or investigation-related accessory.
- Intelligent and observant expression.
- Victorian mystery atmosphere.

Hermione Granger

- Recognizable young witch appearance.
- Detailed wizard-school clothing.
- Wand and books as accessories.
- Intelligent and confident expression.
- Magical academy atmosphere.

Jack Sparrow

- Recognizable pirate captain appearance.
- Pirate hat.
- Detailed braided hair and accessories.
- Pirate clothing and jewellery.
- Playful and adventurous expression.
- Fantasy harbour atmosphere.

Tony Stark

- Recognizable futuristic genius inventor appearance.
- Detailed modern suit.
- Arc reactor-inspired chest technology.
- Confident expression.
- Futuristic workshop atmosphere.

Use recognizable character-inspired artwork only where the image-generation system permits it. Do not claim official licensed artwork.

3. Image composition

Generate each character as a separate image.

Preferred specifications:

- Portrait orientation, approximately 3:4.
- High resolution.
- Character visible from waist up or three-quarter body.
- Character centred in the image.
- Face clearly visible.
- Consistent camera angle.
- Consistent lighting and rendering quality.
- Background should complement the Sky Kingdom theme.
- Prefer transparent backgrounds if supported; otherwise use a visually compatible background.

Do not generate one combined image containing all four characters.

The application needs four separate image assets.

4. Save generated images inside the project

After generating the images:

Create a suitable local asset directory, for example:

frontend/public/assets/speaking/characters/

Save the images with clear filenames:

- sherlock-holmes-3d.png
- hermione-granger-3d.png
- jack-sparrow-3d.png
- tony-stark-3d.png

Adjust the directory to match the actual frontend structure.

The images must be physically present in the project and served as local assets.

Do not depend on temporary image-generation URLs or external image hosting.

5. Integrate the generated images into React

Find the existing Character Collection component.

Replace the current cartoon/emoji character images with the four newly generated image assets.

Each card must display the corresponding generated 3D image.

Also integrate the same character image into the active Speaking conversation screen when that character is selected.

Character mapping:

- Sherlock Holmes → sherlock-holmes-3d.png
- Hermione Granger → hermione-granger-3d.png
- Jack Sparrow → jack-sparrow-3d.png
- Tony Stark → tony-stark-3d.png

Use the existing character IDs and selection logic.

Do not change character identity, Gemini Live integration, backend APIs, voice configuration or conversation functionality.

6. Character Collection UI

Create a premium character-selection layout.

Each character card should have:

- Large 3D character image.
- Character name.
- Short personality description.
- Speaking topics.
- Difficulty level.
- Talk to Character button.

Use the existing Sky Kingdom design system:

- Blue sky background.
- Translucent glass cards.
- Teal glowing actions.
- Gold highlights.
- Premium shadows and depth.

The generated characters should be the visual focus of the cards.

Avoid cropping faces or hiding important character details.

Use object-fit and object-position appropriately for each asset.

7. Active conversation screen

When the learner selects a character:

- Display that character's actual generated image prominently.
- Keep the image visible during the live conversation.
- Preserve existing Gemini Live audio behavior.
- Keep microphone and conversation controls functional.
- Use the selected character's existing personality instructions.

Do not use a different random image during conversation.

8. Verification

After integration:

1. Verify all four generated image files exist.
2. Verify React loads the local images successfully.
3. Verify each character card displays the correct image.
4. Verify selecting each character opens the correct conversation screen.
5. Verify the selected character image appears in that screen.
6. Verify responsive image rendering.
7. Run frontend lint and type checks.
8. Run relevant existing tests.

9. Important execution rule

Do not stop after creating the image-generation prompts.

The required deliverable is:

- Four actual generated 3D image files.
- Four images saved locally inside the project.
- All four images integrated into the existing Character Collection.
- Selected character image displayed in the Speaking conversation screen.
- Existing Speaking and Gemini Live functionality preserved.

If no image-generation tool is available in the current environment, clearly report that limitation. Do not silently substitute cartoon CSS illustrations or claim images were generated.

At completion, provide the exact asset paths and files modified.