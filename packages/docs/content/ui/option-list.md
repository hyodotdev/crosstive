---
title: OptionList
description: A list of options with a mark on the chosen one, for a page or a sheet of its own.
generated: ui OptionList, props OptionList
---

## Put it in a screen that scrolls

The list scrolls by itself, and React Native does not allow a list inside a
scroll view of the same direction. Pass `scrollEnabled={false}` there. Every
row is then mounted, so keep the list short.

A [select](/ui/select) shows the same list from a field.
