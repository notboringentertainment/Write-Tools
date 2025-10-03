import React, { useEffect, useRef, useState } from 'react';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { Schema, DOMParser } from 'prosemirror-model';
import { history, undo, redo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { screenplaySchema, createPage } from './schema/screenplaySchema';
import { screenplayKeymap } from './plugins/screenplayKeymap';
import { pageViewPlugin } from './plugins/pageView';
import { createInputRules } from './plugins/inputRules';
import { smartTypePlugin, completionPlugin } from './plugins/smartType';
import { autoFormatPlugin } from './plugins/autoFormat';
import { doubleEnterPlugin } from './plugins/doubleEnter';
import { autoCapitalizePlugin } from './plugins/autoCapitalize';
import { gapCursor } from 'prosemirror-gapcursor';
import './ProseMirrorEditor.css';

interface ProseMirrorEditorProps {
  initialContent?: string;
  onContentChange?: (content: string) => void;
  projectTitle?: string;
  projectAuthor?: string;
  projectContact?: string;
}

export const ProseMirrorEditor: React.FC<ProseMirrorEditorProps> = ({
  initialContent = '',
  onContentChange,
  projectTitle = 'Untitled',
  projectAuthor,
  projectContact
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [pageStatus, setPageStatus] = useState('Page 1 of 1');
  const [currentElement, setCurrentElement] = useState('Action');

  // Function to change element type
  const changeElementType = (elementType: string) => {
    if (!viewRef.current) return;
    
    const view = viewRef.current;
    const { state } = view;
    const { selection, tr } = state;
    const { $from } = selection;
    
    // Map display name to schema node type
    const typeMap: {[key: string]: string} = {
      'Scene Heading': 'scene_heading',
      'Action': 'action',
      'Character': 'character',
      'Parenthetical': 'parenthetical',
      'Dialogue': 'dialogue',
      'Transition': 'transition',
      'Centered': 'centered'
    };
    
    const nodeName = typeMap[elementType];
    if (!nodeName) return;
    
    const nodeType = state.schema.nodes[nodeName];
    if (!nodeType) return;
    
    // Find the element node (should be at depth 2: doc > page > element)
    let depth = $from.depth;
    let elementDepth = depth;
    
    // Find the screenplay element (not page, not doc)
    while (elementDepth > 0 && $from.node(elementDepth).type.name === 'page') {
      elementDepth--;
    }
    if (elementDepth > 0 && $from.node(elementDepth).type.name === 'doc') {
      elementDepth++;
    }
    
    const elementNode = $from.node(elementDepth);
    const elementPos = $from.before(elementDepth);
    
    // Save cursor position relative to the element
    const cursorOffset = $from.pos - elementPos - 1;
    
    // Create a new node of the desired type with the same content
    const newNode = nodeType.create(null, elementNode.content);
    
    // Replace the current node with the new type
    const transaction = tr.replaceWith(elementPos, elementPos + elementNode.nodeSize, newNode);
    
    // Restore cursor position
    const newCursorPos = elementPos + 1 + Math.min(cursorOffset, newNode.content.size);
    try {
      transaction.setSelection(state.selection.constructor.near(transaction.doc.resolve(newCursorPos)));
    } catch (e) {
      // Fallback to end of new node if position is invalid
      transaction.setSelection(state.selection.constructor.near(transaction.doc.resolve(elementPos + newNode.nodeSize - 1)));
    }
    
    view.dispatch(transaction);
    view.focus();
  };

  useEffect(() => {
    if (!editorRef.current || viewRef.current) return;

    // Create initial document
    let doc;
    
    if (initialContent) {
      try {
        // Try to parse JSON content
        const parsed = JSON.parse(initialContent);
        doc = screenplaySchema.nodeFromJSON(parsed);
      } catch (e) {
        // Fallback to creating a simple document with the text
        const actionNode = screenplaySchema.nodes.action.create({}, 
          initialContent ? screenplaySchema.text(initialContent) : null
        );
        const page = screenplaySchema.nodes.page.create({ number: 1 }, [actionNode]);
        doc = screenplaySchema.nodes.doc.create({}, [page]);
      }
    } else {
      // Create empty document with one page
      doc = screenplaySchema.nodes.doc.create({}, [createPage(1)]);
    }

    // Create editor state
    const state = EditorState.create({
      doc,
      schema: screenplaySchema,
      plugins: [
        history(),
        completionPlugin(), // Must come before keymaps to handle Enter/Tab
        smartTypePlugin(),
        keymap({ ...screenplayKeymap, 'Mod-z': undo, 'Mod-y': redo }),
        keymap(baseKeymap),
        autoCapitalizePlugin, // Auto-capitalize first letter of action/dialogue
        autoFormatPlugin(), // Must come before input rules
        createInputRules(),
        doubleEnterPlugin(),
        gapCursor(),
        pageViewPlugin
      ]
    });

    // Create editor view
    const view = new EditorView(editorRef.current, {
      state,
      dispatchTransaction(transaction) {
        const newState = view.state.apply(transaction);
        view.updateState(newState);
        
        // Update page status and notify parent
        if (transaction.docChanged || transaction.selection) {
          const pageCount = newState.doc.content.childCount;
          const selection = newState.selection;
          let currentPage = 1;
          
          // Find which page the cursor is on
          let offset = 0;
          newState.doc.forEach((node, nodeOffset) => {
            if (nodeOffset <= selection.from && nodeOffset + node.nodeSize > selection.from) {
              return false; // Found it
            }
            currentPage++;
          });
          
          setPageStatus(`Page ${currentPage} of ${pageCount}`);
          
          // Update current element type based on cursor position
          const $pos = newState.selection.$from;
          const parentNode = $pos.parent;
          if (parentNode && parentNode.type) {
            const elementName = parentNode.type.name;
            const displayNames: {[key: string]: string} = {
              scene_heading: 'Scene Heading',
              action: 'Action',
              character: 'Character',
              parenthetical: 'Parenthetical',
              dialogue: 'Dialogue',
              transition: 'Transition',
              centered: 'Centered',
              page_break: 'Page Break'
            };
            setCurrentElement(displayNames[elementName] || 'Action');
          }
          
          // Notify parent of content change
          if (transaction.docChanged && onContentChange) {
            const content = newState.doc.toJSON();
            onContentChange(JSON.stringify(content));
          }
        }
      },
      attributes: {
        class: 'ProseMirror',
        spellcheck: 'true'
      }
    });

    // Focus the editor
    view.focus();

    viewRef.current = view;

    return () => {
      if (viewRef.current) {
        viewRef.current.destroy();
        viewRef.current = null;
      }
    };
  }, []); // Only create editor once on mount

  const elementTypes = [
    'Scene Heading',
    'Action',
    'Character',
    'Parenthetical',
    'Dialogue',
    'Transition',
    'Centered'
  ];

  return (
    <div className="prosemirror-editor-wrapper">
      <div className="toolbar">
        <div className="toolbar-left">
          <label className="element-selector-label">Element:</label>
          <select 
            className="element-selector"
            value={currentElement}
            onChange={(e) => changeElementType(e.target.value)}
          >
            {elementTypes.map(type => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
          <span className="toolbar-hint">or press Shift+Tab to cycle</span>
        </div>
        <span className="toolbar-info">{pageStatus} • Screenplay Format</span>
      </div>
      <div className="editor-scroll-container">
        <div ref={editorRef} className="prosemirror-editor" />
      </div>
    </div>
  );
};

export default ProseMirrorEditor;