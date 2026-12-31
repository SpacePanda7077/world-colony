import {
    Collider,
    ColliderDesc,
    KinematicCharacterController,
    RigidBody,
    RigidBodyDesc,
    World,
} from "@dimforge/rapier2d-compat";
import { InputType } from "../playerInput";
import { MathHelper } from "../utils/Math-Helper";

export class Physics {
    world: World;
    rigidBody: RigidBody;
    collider: Collider;
    speed = 150;
    velocity = { x: 0, y: 0 };
    push = { x: 0, y: 0 }; // knockback, in pixels a second
    characterController: KinematicCharacterController;

    constructor(world: World, x: number, y: number) {
        this.world = world;
        this.createBody(x, y);
    }

    createBody(x: number, y: number) {
        const rbdesc = RigidBodyDesc.kinematicPositionBased().setTranslation(
            x,
            y,
        );
        this.rigidBody = this.world.createRigidBody(rbdesc);
        // A small box at the feet
        const coldesc = ColliderDesc.roundCuboid(16, 8, 4).setTranslation(
            0,
            16,
        );
        this.collider = this.world.createCollider(coldesc, this.rigidBody);
        this.characterController = this.world.createCharacterController(0.5);
    }

    get position() {
        return this.rigidBody.translation();
    }

    move() {
        this.characterController.computeColliderMovement(
            this.collider,
            this.velocity,
        );
        const movement = this.characterController.computedMovement();
        const pos = this.rigidBody.translation();
        this.rigidBody.setNextKinematicTranslation({
            x: pos.x + movement.x,
            y: pos.y + movement.y,
        });
    }

    update(dt: number, input: InputType) {
        const direction = MathHelper.normalize({
            x: input.horizontal,
            y: input.vertical,
        });
        this.velocity.x = (direction.x * this.speed + this.push.x) * dt;
        this.velocity.y = (direction.y * this.speed + this.push.y) * dt;
        const fade = Math.exp(-12 * dt);
        this.push.x *= fade;
        this.push.y *= fade;
        this.move();
    }
}
