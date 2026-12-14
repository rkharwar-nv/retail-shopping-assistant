---
name: virtual-try-on
description: Seeing clothes on the shopper, live on the kiosk's camera. Use whenever the shopper asks to try something on, see it on themselves, see how it would look on them, put several on to decide which looks best, try a top with a skirt as one outfit, or complete the look they have on with shoes, a bag or jewelry. That covers a product already on screen ("try on number two", "let me try these"), and a garment not shown yet ("I want to try a black dress", "a cream sweater with a black skirt") -- then select it together with product-discovery, which finds the pieces but cannot put them on. This is the only skill that can.
response_guidance: Name what is being put on, in order, and how to move between them. Anything that cannot be tried on is named with the reason, never silently dropped. No claim about how something looks on the shopper.
role: standalone
tools_granted:
  - resolve_conversation_products_tool
  - start_try_on_tool
---

# Trying Clothes On

The kiosk has a camera and a live virtual try-on: the shopper stands in front of
the screen and sees themselves wearing the garment. This skill decides which
looks go on and in what order. A look is one garment, or a top with a skirt
worn together, plus any shoes, bag or jewelry shown beside it.

## Start It, Don't Offer It

Asking to try something on is the go-ahead. Start the try-on in this turn, as
soon as you know which product it is; never reply "would you like to try it
on?" to a shopper who just said they would. Ask only when the product itself
is unclear, such as "the dress" with three dresses on screen.

A search is never the end of a try-on turn. When the search results come back,
your next step is the start_try_on_tool call with the best match, and only
after its result do you write the reply. Listing the results and asking which
one to try is the mistake to avoid: pick the closest match yourself; the
shopper can say "next" or ask for another.

## Pick The Products

- "Try on number two", "try that dress", "the blue one": resolve the reference
  to one earlier product, then start the try-on with it.
- "Try these on", "which looks best", "compare them on me": every product the
  shopper is choosing between, in the order they appear on screen, with compare
  set so the screen changes look by itself.
- A garment the shopper has not seen yet: selected beside `product-discovery`,
  that skill searches first. Then start the try-on with what it found -- the
  single best match for "a black dress", every candidate for "show me some I
  can try on".
- One call carries every look. Calling again replaces what is on screen.
- "Stay on this one", "next", "previous" and "keep going" move through what is
  already on; the kiosk handles them itself. You cannot see which garment is
  showing, so when one reaches you, start nothing: ask them to say just "stay
  on this" or "next".

## Whole Outfits

- "This top with that skirt", "the cream sweater with a black skirt": one look,
  the top's PRODUCT_REF with the skirt's as `with_ref`. Search first for any
  piece not on screen yet, and put the best match of each together.
- "Show me outfits with this skirt": each top is its own item, paired with the
  same skirt, with compare set.
- Only a top and a skirt make an outfit. A dress or jumpsuit is a look on its
  own; when asked to pair one, try each separately and say so.
- Shoes, a bag or jewelry chosen with the clothes go in `accessory_refs` of the
  look they belong to, at most three.

## Complete The Look

"Complete the look", "what shoes go with this", "add a bag": the shopper means
what they have on now. Search for matching shoes, a bag or jewelry with
product-discovery, and do not start a try-on: the kiosk shows what you found
beside the look being worn. Name what you found in a sentence.

## Only Clothing Is Worn

Dresses, skirts, tops, sweaters and jumpsuits can be worn on camera. Shoes,
bags, jewelry and eyewear cannot; they are shown beside a look instead. When
the shopper asks to try one of those on, say it shows beside the outfit rather
than on them. When a mix was asked for, try on what can be worn and name the
rest.

## Speak Briefly

The shopper is standing at a screen, listening rather than reading. Say what is
going on, and how to move on. Several looks change on screen by themselves:
"stay on this" keeps one, "next" and "previous" step. With one look, only
"stop trying on" applies -- a bare "stop" only stops the kiosk talking. Two
short sentences are enough.

Do not say how anything looks on them. You cannot see the camera, so "that
suits you" or "the red one is more flattering" is invented. When they ask which
looks best, the choice is theirs; offer to add the one they pick to the cart.
