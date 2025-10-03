import { Plugin, PluginKey } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

/**
 * Plugin to auto-capitalize the first letter of action and dialogue lines
 */
export const autoCapitalizePlugin = new Plugin({
  key: new PluginKey('autoCapitalize'),
  
  props: {
    handleTextInput(view: EditorView, from: number, to: number, text: string) {
      const { state } = view;
      const { $from } = state.selection;
      const parent = $from.parent;
      
      // Only capitalize in action and dialogue nodes
      if (parent.type.name !== 'action' && parent.type.name !== 'dialogue') {
        return false;
      }
      
      // Only capitalize if we're at the start of the node or after whitespace
      const textBefore = parent.textContent.substring(0, $from.parentOffset);
      const isFirstChar = textBefore.trim().length === 0;
      
      if (!isFirstChar || !text) {
        return false;
      }
      
      // If the text starts with a lowercase letter, capitalize it
      const firstChar = text[0];
      if (firstChar && firstChar.toLowerCase() === firstChar && firstChar.toUpperCase() !== firstChar) {
        const capitalizedText = firstChar.toUpperCase() + text.slice(1);
        
        // Insert the capitalized text instead
        const tr = state.tr.insertText(capitalizedText, from, to);
        view.dispatch(tr);
        
        return true; // Prevent default text input
      }
      
      return false;
    }
  }
});


