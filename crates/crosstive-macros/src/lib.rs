//! Attribute macros that mark a Rust trait or type as part of a module spec.
//!
//! The generator reads the same source with its own parser and reports spec
//! mistakes with full context. These macros only make a spec crate compile:
//! they strip the marker attributes, add common derives, and give events a
//! signature an implementation can provide.

use proc_macro::TokenStream;
use quote::quote;
use syn::{parse_macro_input, parse_quote};

/// Marks a trait as a module.
///
/// `#[crosstive::event] fn changed(&self) -> T;` becomes
/// `fn changed(&self, emitter: Emitter<T>) -> Subscription;`: the runtime
/// calls it when the first listener subscribes and drops the subscription
/// when the last one leaves.
#[proc_macro_attribute]
pub fn module(_arguments: TokenStream, item: TokenStream) -> TokenStream {
    let mut item = parse_macro_input!(item as syn::ItemTrait);
    strip_markers(&mut item);
    item.supertraits.push(parse_quote!(::core::marker::Send));
    item.supertraits.push(parse_quote!(::core::marker::Sync));
    item.supertraits.push(parse_quote!('static));
    if item.colon_token.is_none() {
        item.colon_token = Some(Default::default());
    }
    quote! {
        #[allow(async_fn_in_trait)]
        #item
    }
    .into()
}

/// Marks a trait as a view: its methods are commands and events of one view,
/// and `props` names the record that holds its props.
///
/// Swift, Kotlin, and TypeScript implement a view, so the trait only has to
/// compile. Write `#[crosstive::platforms(...)]` below this attribute.
#[proc_macro_attribute]
pub fn view(_arguments: TokenStream, item: TokenStream) -> TokenStream {
    let mut item = parse_macro_input!(item as syn::ItemTrait);
    item.attrs.retain(|attr| !is_marker(attr));
    strip_markers(&mut item);
    quote!(#item).into()
}

fn is_marker(attr: &syn::Attribute) -> bool {
    let path = attr.path();
    path.segments.len() == 2 && path.segments[0].ident == "crosstive"
}

/// Removes the marker attributes of every method and gives an event the
/// signature an implementation provides.
fn strip_markers(item: &mut syn::ItemTrait) {
    for trait_item in &mut item.items {
        let syn::TraitItem::Fn(function) = trait_item else {
            continue;
        };
        let mut is_event = false;
        function.attrs.retain(|attr| {
            let ours = is_marker(attr);
            is_event |= ours && attr.path().segments[1].ident == "event";
            !ours
        });
        if is_event {
            let payload = match &function.sig.output {
                syn::ReturnType::Type(_, payload) => payload.as_ref().clone(),
                syn::ReturnType::Default => parse_quote!(()),
            };
            function
                .sig
                .inputs
                .push(parse_quote!(emitter: ::crosstive::Emitter<#payload>));
            function.sig.output = parse_quote!(-> ::crosstive::Subscription);
        }
    }
}

/// Marks a struct as a record: a value with named fields.
#[proc_macro_attribute]
pub fn record(_arguments: TokenStream, item: TokenStream) -> TokenStream {
    let item = parse_macro_input!(item as syn::ItemStruct);
    quote! {
        #[derive(Debug, Clone, PartialEq)]
        #item
    }
    .into()
}

/// Marks an enum whose variants may carry named fields.
#[proc_macro_attribute]
pub fn enumeration(_arguments: TokenStream, item: TokenStream) -> TokenStream {
    let item = parse_macro_input!(item as syn::ItemEnum);
    quote! {
        #[derive(Debug, Clone, PartialEq)]
        #item
    }
    .into()
}

/// Marks an enum as the error type of a module's fallible members.
#[proc_macro_attribute]
pub fn error(_arguments: TokenStream, item: TokenStream) -> TokenStream {
    let item = parse_macro_input!(item as syn::ItemEnum);
    let name = &item.ident;
    quote! {
        #[derive(Debug, Clone, PartialEq)]
        #item

        impl ::core::fmt::Display for #name {
            fn fmt(&self, f: &mut ::core::fmt::Formatter<'_>) -> ::core::fmt::Result {
                ::core::fmt::Debug::fmt(self, f)
            }
        }

        impl ::std::error::Error for #name {}
    }
    .into()
}
