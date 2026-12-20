/* Depth of field that reuses a depth buffer an earlier pass already rendered.
 *
 * The vendored BokehPass renders the whole scene a second time with a depth
 * material; on the Ultra pipeline SSAOPass has already rendered a normal +
 * depth buffer (its normalRenderTarget.depthTexture), so this pass feeds that
 * depth texture to the vendored BokehShader with DEPTH_PACKING = 0 — the same
 * depth sampling SSAOShader uses. It removes one full scene render per frame
 * and the extra depth render target, with the same blur maths as BokehPass.
 */

import { ShaderMaterial, UniformsUtils } from 'three';
import { Pass, FullScreenQuad } from './Pass.js';
import { BokehShader } from '../shaders/BokehShader.js';

class DepthOfFieldPass extends Pass {

	constructor( { depthTexture = null, camera = null, focus = 4.4, aperture = 0.00035, maxblur = 0.006 } = {} ) {

		super();

		const shader = BokehShader;
		const uniforms = UniformsUtils.clone( shader.uniforms );

		uniforms[ 'tDepth' ].value = depthTexture;
		uniforms[ 'focus' ].value = focus;
		uniforms[ 'aperture' ].value = aperture;
		uniforms[ 'maxblur' ].value = maxblur;
		uniforms[ 'aspect' ].value = 1;

		this.camera = camera;
		this.uniforms = uniforms;

		this.material = new ShaderMaterial( {
			defines: Object.assign( {}, shader.defines, { DEPTH_PACKING: 0, PERSPECTIVE_CAMERA: 1 } ),
			uniforms: uniforms,
			vertexShader: shader.vertexShader,
			// A depth texture wants its own precision on mobile GPUs; SSAOShader
			// declares the same qualifier for the same buffer.
			fragmentShader: shader.fragmentShader.replace(
				'uniform sampler2D tDepth;',
				'uniform highp sampler2D tDepth;'
			),
		} );

		this.fsQuad = new FullScreenQuad( this.material );

	}

	render( renderer, writeBuffer, readBuffer /*, deltaTime, maskActive*/ ) {

		this.uniforms[ 'tColor' ].value = readBuffer.texture;
		if ( this.camera ) {

			this.uniforms[ 'nearClip' ].value = this.camera.near;
			this.uniforms[ 'farClip' ].value = this.camera.far;

		}

		if ( this.renderToScreen ) {

			renderer.setRenderTarget( null );
			this.fsQuad.render( renderer );

		} else {

			renderer.setRenderTarget( writeBuffer );
			if ( this.clear ) renderer.clear();
			this.fsQuad.render( renderer );

		}

	}

	setSize( width, height ) {

		this.uniforms[ 'aspect' ].value = width / Math.max( height, 1 );

	}

	dispose() {

		this.material.dispose();
		this.fsQuad.dispose();

	}

}

export { DepthOfFieldPass };
